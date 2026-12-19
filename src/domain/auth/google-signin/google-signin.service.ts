import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import {
  generateToken,
  hashToken,
} from '../../../platform/common/crypto/token.util.js';
import type { Env } from '../../../platform/config/env.schema.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { AppLinksService } from '../../../platform/links/app-links.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { GoogleCalendarApi } from '../../../integrations/google-calendar/google-calendar.api.js';
import { GoogleCredentialsService } from '../../staff/google-calendar/google-credentials.service.js';
import { StaffService } from '../../staff/staff.service.js';
import { AuthService } from '../auth.service.js';
import type { SessionDto } from '../auth.dto.js';
import {
  HANDOFF_TTL_MS,
  SIGN_IN_STATE_TTL_MS,
  decideGoogleSignIn,
} from './google-signin.rules.js';

/** Same lock as the code bootstrap, so a code and a Google sign-in cannot both create the first owner. */
const BOOTSTRAP_LOCK_ID = 7_305_001;
/** Handoff rows older than this are deleted on the next sign-in. */
const KEEP_MS = 24 * 60 * 60 * 1000;

const STAFF_SELECT = {
  id: true,
  email: true,
  active: true,
  googleSub: true,
  inviteTokenHash: true,
  inviteAcceptedAt: true,
  inviteTokenExpiresAt: true,
} as const;

/**
 * Sign-in with Google. Google proves who the person is (a verified ID token); the staff table decides whether they
 * may come in. The app never receives a token in a link: the callback hands it a one-time code that only the
 * holder of the PKCE verifier can trade for a session.
 */
@Injectable()
export class GoogleSignInService {
  private readonly logger = new Logger(GoogleSignInService.name);
  private readonly stateKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly api: GoogleCalendarApi,
    private readonly staff: StaffService,
    private readonly credentials: GoogleCredentialsService,
    private readonly auth: AuthService,
    private readonly bus: EventBus,
    private readonly links: AppLinksService,
  ) {
    this.stateKey = createHmac(
      'sha256',
      config.get('JWT_SECRET', { infer: true }),
    )
      .update('google-sign-in-state')
      .digest();
  }

  start(codeChallenge: string, returnTo: ReturnTo): { url: string } {
    if (!this.api.isSignInConfigured())
      throw domainError('google_signin_not_configured');
    const nonce = randomBytes(16).toString('base64url');
    return {
      url: this.api.signInUrl(
        this.signState({ codeChallenge, nonce, returnTo }),
        nonce,
      ),
    };
  }

  /** Runs Google's callback and returns where to send the browser: the app's handoff page with a code or a reason. */
  async callback(query: {
    code?: string;
    state?: string;
    error?: string;
  }): Promise<string> {
    const state = query.state ? this.verifyState(query.state) : null;
    // Without a valid state the caller is unknown; the web page is the one that can show the reason.
    const to: ReturnTo = state?.returnTo ?? 'web';
    const refuse = (error: string) =>
      this.links.googleSignInResult(to, { error });
    if (query.error)
      return refuse(
        query.error === 'access_denied' ? 'cancelled' : 'google_error',
      );
    if (!query.code || !state) return refuse('invalid_state');
    let identity;
    try {
      identity = await this.api.exchangeSignInCode(query.code);
    } catch (e) {
      this.logger.warn(
        `Google sign-in exchange failed: ${e instanceof Error ? e.message : String(e)}`,
      );
      return refuse('google_error');
    }
    if (identity.nonce !== state.nonce) return refuse('invalid_state');

    const [bySub, byEmail, staffCount] = await Promise.all([
      this.prisma.staff.findUnique({
        where: { googleSub: identity.sub },
        select: STAFF_SELECT,
      }),
      this.prisma.staff.findUnique({
        where: { email: identity.email },
        select: STAFF_SELECT,
      }),
      this.prisma.staff.count(),
    ]);
    const verdict = decideGoogleSignIn({
      identity,
      bySub,
      byEmail,
      staffCount,
      ownerEmail: this.config.get('OWNER_EMAIL', { infer: true }),
      now: new Date(),
    });
    if (verdict.kind === 'refused') return refuse(verdict.code);

    let staffId: string;
    if (verdict.kind === 'create-owner') {
      const owner = await this.createOwner(identity.email, identity.sub);
      if (!owner) return refuse('not_set_up');
      staffId = owner;
    } else {
      staffId = verdict.staffId;
      if (
        verdict.link &&
        !(await this.staff.linkGoogleAccount(staffId, identity.sub))
      )
        return refuse('google_account_mismatch');
    }

    // A calendar already connected (maybe another Google account, through the settings) is kept.
    const calendarConnected = await this.credentials.isConnected(staffId);
    // Google sends a refresh token only on a consent screen. A calendar granted before (the app was connected, then
    // its row was lost) comes back without one: ask once more with the consent screen, so the member connects in this
    // one sign-in instead of again from the app.
    if (
      !calendarConnected &&
      !identity.calendar &&
      identity.calendarGranted &&
      !state.consent
    )
      return this.api.signInUrl(
        this.signState({ ...state, consent: true }),
        state.nonce,
        { consent: true, loginHint: identity.email },
      );
    if (identity.calendar && !calendarConnected) {
      try {
        await this.credentials.save(staffId, identity.calendar);
        await this.bus.publish('staff.google-calendar-connected', { staffId });
      } catch (e) {
        // The sign-in still succeeds; the app shows the calendar as not connected, with its connect button.
        this.logger.warn(
          `Saving the calendar of a Google sign-in failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    }
    const code = await this.issueHandoff(staffId, state.codeChallenge);
    return this.links.googleSignInResult(to, { code });
  }

  /** Trades the handoff code for a session. Wrong, expired, spent and a verifier that does not match all look the same. */
  async exchange(
    code: string,
    codeVerifier: string,
    userAgent?: string,
  ): Promise<SessionDto> {
    const invalid = () => domainError('google_handoff_invalid');
    const row = await this.prisma.authHandoff.findUnique({
      where: { codeHash: hashToken(code) },
    });
    if (!row || row.consumedAt || row.expiresAt.getTime() <= Date.now())
      throw invalid();
    const challenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    if (!safeEqual(challenge, row.codeChallenge)) throw invalid();
    // Spent on `consumedAt` again, so two requests with the same code cannot both sign in.
    const spent = await this.prisma.authHandoff.updateMany({
      where: { id: row.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (spent.count !== 1) throw invalid();
    return this.auth.signInStaff(row.staffId, userAgent);
  }

  private async createOwner(
    email: string,
    googleSub: string,
  ): Promise<string | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_ID}::bigint)`;
      if ((await tx.staff.count()) > 0) return null;
      // The name is asked in the app after the first sign-in; Google's display name is not trusted for it.
      const owner = await this.staff.createOwner(tx, {
        name: '',
        email,
        phone: null,
        googleSub,
      });
      return owner.id;
    });
  }

  private async issueHandoff(
    staffId: string,
    codeChallenge: string,
  ): Promise<string> {
    const code = generateToken();
    const now = Date.now();
    await this.prisma.authHandoff.deleteMany({
      where: { createdAt: { lt: new Date(now - KEEP_MS) } },
    });
    await this.prisma.authHandoff.create({
      data: {
        codeHash: hashToken(code),
        staffId,
        codeChallenge,
        expiresAt: new Date(now + HANDOFF_TTL_MS),
      },
    });
    return code;
  }

  private signState(data: SignInState): string {
    const payload = Buffer.from(
      JSON.stringify({ ...data, ts: Date.now() }),
    ).toString('base64url');
    return `${payload}.${this.mac(payload)}`;
  }

  private verifyState(state: string): SignInState | null {
    const [payload, signature] = state.split('.');
    if (!payload || !signature || !safeEqual(signature, this.mac(payload)))
      return null;
    try {
      const parsed = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as {
        codeChallenge?: unknown;
        nonce?: unknown;
        returnTo?: unknown;
        consent?: unknown;
        ts?: unknown;
      };
      const now = Date.now();
      if (
        typeof parsed.codeChallenge !== 'string' ||
        typeof parsed.nonce !== 'string' ||
        typeof parsed.ts !== 'number' ||
        now - parsed.ts > SIGN_IN_STATE_TTL_MS ||
        parsed.ts > now + 60_000
      )
        return null;
      return {
        codeChallenge: parsed.codeChallenge,
        nonce: parsed.nonce,
        returnTo:
          parsed.returnTo === 'app' || parsed.returnTo === 'oauth'
            ? parsed.returnTo
            : 'web',
        consent: parsed.consent === true,
      };
    } catch {
      return null;
    }
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.stateKey)
      .update(payload)
      .digest('base64url');
  }
}

type ReturnTo = 'web' | 'app' | 'oauth';

interface SignInState {
  codeChallenge: string;
  nonce: string;
  returnTo: ReturnTo;
  /** Set on the second consent page, asked for a refresh token; never a third. */
  consent?: boolean;
}

const safeEqual = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
