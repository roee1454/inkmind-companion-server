import type { INestApplication } from '@nestjs/common';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/platform/prisma/prisma.service.js';
import { ObjectStorage } from '../../src/platform/storage/object-storage.js';
import { HebcalClient } from '../../src/integrations/hebcal/hebcal.client.js';
import {
  FcmClient,
  FcmTokenGone,
} from '../../src/integrations/fcm/fcm.client.js';
import {
  WebPushClient,
  SubscriptionGone,
  type PushPayload,
  type WebPushTarget,
} from '../../src/integrations/web-push/web-push.client.js';
import { WhatsAppGateway } from '../../src/domain/whatsapp/whatsapp.gateway.service.js';
import { ModelProvider } from '../../src/integrations/anthropic/model-provider.client.js';
import { FakeWhatsAppGateway } from './fake-whatsapp.js';
import { FakeLifecycleQueue } from './fake-lifecycle-queue.js';
import { FakeBookingTimerQueue } from './fake-booking-timer-queue.js';
import { FakeMediaRetryQueue } from './fake-media-retry-queue.js';
import { MediaRetryQueue } from '../../src/flows/whatsapp-webhook/media/media-retry.queue.js';
import { BookingTimerQueue } from '../../src/flows/booking-engine/timers/timer.queue.js';
import { FakeGoogleCalendarApi } from './fake-google.js';
import { GoogleCalendarApi } from '../../src/integrations/google-calendar/google-calendar.api.js';
import { LifecycleQueue } from '../../src/flows/lifecycle/messages/message.queue.js';
import { ScriptedModels } from './scripted-model.js';
import { InMemoryObjectStorage } from './in-memory-object-storage.js';
import { FakeCostSources } from './fake-costs.js';
import { UsdRateClient } from '../../src/integrations/fx/usd-rate.client.js';
import { AnthropicCostClient } from '../../src/integrations/anthropic/cost-report.client.js';
import { WhatsAppPricingClient } from '../../src/integrations/whatsapp/pricing-analytics.client.js';

/** Web Push without the network: records what would be sent and can simulate failures. */
export class FakeWebPushClient {
  publicKey: string | null = 'test-vapid-public-key';
  configured = true;
  sent: { target: WebPushTarget; payload: PushPayload }[] = [];
  /** Endpoints that answer as if the subscription had expired (HTTP 410). */
  gone = new Set<string>();
  isConfigured = () => this.configured;
  async send(target: WebPushTarget, payload: PushPayload): Promise<void> {
    if (this.gone.has(target.endpoint)) throw new SubscriptionGone();
    this.sent.push({ target, payload });
  }
  reset(): void {
    this.publicKey = 'test-vapid-public-key';
    this.configured = true;
    this.sent = [];
    this.gone.clear();
  }
}

/** FCM without the network: records what would be sent and can simulate a token Firebase no longer knows. */
export class FakeFcmClient {
  configured = true;
  sent: { token: string; payload: PushPayload }[] = [];
  gone = new Set<string>();
  isConfigured = () => this.configured;
  async send(token: string, payload: PushPayload): Promise<void> {
    if (this.gone.has(token)) throw new FcmTokenGone();
    this.sent.push({ token, payload });
  }
  reset(): void {
    this.configured = true;
    this.sent = [];
    this.gone.clear();
  }
}

export interface TestApp {
  app: INestApplication;
  http: () => ReturnType<typeof request>;
  prisma: PrismaService;
  /** Every mail the server "sent" since the last `resetDatabase`. */
  mail: InMemoryMailTransport;
  storage: InMemoryObjectStorage;
  webPush: FakeWebPushClient;
  fcm: FakeFcmClient;
  whatsapp: FakeWhatsAppGateway;
  lifecycleQueue: FakeLifecycleQueue;
  bookingTimers: FakeBookingTimerQueue;
  mediaRetry: FakeMediaRetryQueue;
  google: FakeGoogleCalendarApi;
  models: ScriptedModels;
  /** What Anthropic, Meta and the dollar-rate sources answer the costs page (BC-074). */
  costs: FakeCostSources;
  /** Replace `fetchHolidays` per test to control what the holiday picker sees. */
  hebcal: { fetchHolidays: HebcalClient['fetchHolidays'] };
  close: () => Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const mail = new InMemoryMailTransport();
  const storage = new InMemoryObjectStorage();
  const webPush = new FakeWebPushClient();
  const fcm = new FakeFcmClient();
  const whatsapp = new FakeWhatsAppGateway();
  const lifecycleQueue = new FakeLifecycleQueue();
  const bookingTimers = new FakeBookingTimerQueue();
  const mediaRetry = new FakeMediaRetryQueue();
  const google = new FakeGoogleCalendarApi();
  const models = new ScriptedModels();
  const costs = new FakeCostSources();
  const hebcal: TestApp['hebcal'] = { fetchHolidays: async () => [] };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailTransport)
    .useValue(mail)
    .overrideProvider(ObjectStorage)
    .useValue(storage)
    .overrideProvider(WebPushClient)
    .useValue(webPush)
    .overrideProvider(FcmClient)
    .useValue(fcm)
    .overrideProvider(WhatsAppGateway)
    .useValue(whatsapp)
    .overrideProvider(GoogleCalendarApi)
    .useValue(google)
    .overrideProvider(LifecycleQueue)
    .useValue(lifecycleQueue)
    .overrideProvider(BookingTimerQueue)
    .useValue(bookingTimers)
    .overrideProvider(MediaRetryQueue)
    .useValue(mediaRetry)
    .overrideProvider(ModelProvider)
    .useValue(models)
    .overrideProvider(AnthropicCostClient)
    .useValue(costs.anthropicClient)
    .overrideProvider(WhatsAppPricingClient)
    .useValue(costs.pricingClient)
    .overrideProvider(UsdRateClient)
    .useValue(costs.rateClient)
    .overrideProvider(HebcalClient)
    .useValue({
      fetchHolidays: (...args: Parameters<HebcalClient['fetchHolidays']>) =>
        hebcal.fetchHolidays(...args),
    })
    .compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app);
  await app.init();
  return {
    app,
    http: () => request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    mail,
    storage,
    webPush,
    fcm,
    whatsapp,
    lifecycleQueue,
    bookingTimers,
    mediaRetry,
    google,
    models,
    costs,
    hebcal,
    close: () => app.close(),
  };
}

/** Empties every application table. Called before each test so tests never see each other's rows. */
export async function resetDatabase(t: TestApp): Promise<void> {
  const tables = await t.prisma.$queryRaw<
    { tablename: string }[]
  >`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  const list = tables.map((x) => `"${x.tablename}"`).join(', ');
  await t.prisma.$executeRawUnsafe(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
  t.mail.clear();
  t.storage.objects.clear();
  t.webPush.reset();
  t.fcm.reset();
  t.whatsapp.reset();
  t.bookingTimers.reset();
  t.mediaRetry.reset();
  t.models.reset();
  t.costs.reset();
  t.hebcal.fetchHolidays = async () => [];
}

export interface SessionBody {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  staff: {
    id: string;
    name: string;
    email: string;
    role: string;
    isAdmin: boolean;
  };
}

export const OWNER = {
  name: 'Dana Owner',
  email: 'owner@studio.test',
  phone: '0501234567',
};

/** Creates the first owner through the real endpoints (a mailed code proves the address) and returns the session. */
export async function bootstrapOwner(
  t: TestApp,
  owner: { name: string; email: string; phone: string } = OWNER,
): Promise<SessionBody> {
  await t
    .http()
    .post('/v1/auth/bootstrap/code')
    .send({ email: owner.email })
    .expect(202);
  const res = await t
    .http()
    .post('/v1/auth/bootstrap')
    .send({ ...owner, code: mailedCode(t, owner.email) })
    .expect(201);
  return res.body as SessionBody;
}

export const bearer = (session: { accessToken: string }) => ({
  Authorization: `Bearer ${session.accessToken}`,
});

/** The 6-digit code in the newest mail sent to `email`. */
export function mailedCode(t: TestApp, email: string): string {
  const mail = t.mail.assertSent({ to: email, subject: /קוד ההתחברות/ });
  const code = /\b(\d{6})\b/.exec(mail.text ?? '')?.[1];
  if (!code) throw new Error(`No code in the mail to ${email}`);
  return code;
}

/** Signs in a member through the code flow: asks for a code, reads it from the mail, verifies it. */
export async function signInWithCode(
  t: TestApp,
  email: string,
): Promise<SessionBody> {
  await t.http().post('/v1/auth/code').send({ email }).expect(202);
  const res = await t
    .http()
    .post('/v1/auth/code/verify')
    .send({ email, code: mailedCode(t, email) })
    .expect(200);
  return res.body as SessionBody;
}

/** Creates a member as `admin`, accepts the invite, and returns their session. */
export async function addMember(
  t: TestApp,
  admin: SessionBody,
  member: {
    name: string;
    email: string;
    role?: 'owner' | 'admin' | 'staff';
  },
): Promise<SessionBody> {
  const created = await t
    .http()
    .post('/v1/staff')
    .set(bearer(admin))
    .send({
      name: member.name,
      email: member.email,
      role: member.role ?? 'staff',
    })
    .expect(201);
  const token = new URL(created.body.inviteUrl).searchParams.get('token');
  const accepted = await t
    .http()
    .post('/v1/auth/invite/accept')
    .send({ token, phone: '0509999999' })
    .expect(201);
  return accepted.body as SessionBody;
}
