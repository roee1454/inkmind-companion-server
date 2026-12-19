import type {
  CalendarEventInput,
  GoogleEvent,
  GoogleSignInResult,
  GoogleTokens,
} from '../../src/integrations/google-calendar/google-calendar.api.js';

/** Google without the network: events live in memory, and any call can be made to fail. */
export class FakeGoogleCalendarApi {
  configured = true;
  /** eventId -> where it lives and what it says. */
  events = new Map<
    string,
    { accessToken: string; calendarId: string; input: CalendarEventInput }
  >();
  /** What the artist's personal calendar holds, for the busy-time lookups. */
  personal: GoogleEvent[] = [];
  refreshes = 0;
  revoked: string[] = [];
  fail: {
    insert?: Error;
    patch?: Error;
    delete?: Error;
    list?: Error;
    refresh?: Error;
  } = {};
  private counter = 0;

  isConfigured = () => this.configured;

  signInConfigured = true;
  /** What each callback code of a sign-in brings back; an unknown code fails like Google's `invalid_grant`. */
  identities = new Map<string, Omit<GoogleSignInResult, 'nonce'>>();
  /** The nonce of the last consent page, which Google would echo in the ID token. */
  lastNonce: string | null = null;
  isSignInConfigured = () => this.signInConfigured;
  signInUrl = (
    state: string,
    nonce: string,
    again?: { consent: true; loginHint: string },
  ) => {
    this.lastNonce = nonce;
    const extra = again
      ? `&prompt=consent&login_hint=${encodeURIComponent(again.loginHint)}`
      : '';
    return `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}&nonce=${nonce}${extra}`;
  };
  exchangeSignInCode = async (code: string): Promise<GoogleSignInResult> => {
    const identity = this.identities.get(code);
    if (!identity) throw new Error('invalid_grant');
    return { ...identity, nonce: this.lastNonce };
  };
  authUrl = (state: string) =>
    `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}`;

  exchangeCode = async (code: string): Promise<GoogleTokens> => {
    if (code === 'bad') throw new Error('invalid_grant');
    return {
      accessToken: `access-${code}`,
      refreshToken: `refresh-${code}`,
      expiresAt: new Date(Date.now() + 3_600_000),
      email: 'artist@example.com',
      picture: 'https://pics.example/a.png',
    };
  };

  refresh = async (refreshToken: string) => {
    this.refreshes++;
    if (this.fail.refresh) throw this.fail.refresh;
    await new Promise((r) => setTimeout(r, 5));
    return {
      accessToken: `renewed-${refreshToken}`,
      expiresAt: new Date(Date.now() + 3_600_000),
    };
  };

  revoke = async (refreshToken: string) => {
    this.revoked.push(refreshToken);
  };

  insertEvent = async (
    accessToken: string,
    calendarId: string,
    input: CalendarEventInput,
  ) => {
    if (this.fail.insert) throw this.fail.insert;
    const id = `ev${++this.counter}`;
    this.events.set(id, { accessToken, calendarId, input });
    return id;
  };

  patchEvent = async (
    accessToken: string,
    calendarId: string,
    eventId: string,
    input: CalendarEventInput,
  ) => {
    if (this.fail.patch) throw this.fail.patch;
    if (!this.events.has(eventId))
      throw Object.assign(new Error('not found'), { code: 404 });
    this.events.set(eventId, { accessToken, calendarId, input });
  };

  deleteEvent = async (
    _accessToken: string,
    _calendarId: string,
    eventId: string,
  ) => {
    if (this.fail.delete) throw this.fail.delete;
    this.events.delete(eventId);
  };

  listEvents = async (): Promise<GoogleEvent[]> => {
    if (this.fail.list) throw this.fail.list;
    return this.personal;
  };

  reset(): void {
    this.configured = true;
    this.events.clear();
    this.personal = [];
    this.refreshes = 0;
    this.revoked = [];
    this.fail = {};
    this.signInConfigured = true;
    this.identities.clear();
    this.lastNonce = null;
  }
}
