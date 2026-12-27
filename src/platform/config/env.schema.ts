import { z } from 'zod';

/** Every environment variable the server reads. Validated once at boot; a bad value stops startup. */
export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    /** Slots, reminders and message times are computed in the process timezone; `main.ts` enforces the studio's. */
    TZ: z.string().default('Asia/Jerusalem'),
    APP_URL: z.url(),
    /** The web app's origin. Set, the API allows it with credentials (CORS) and web clients get the refresh token as a
     *  cookie; unset, there is no CORS and no web mode. */
    WEB_ORIGIN: z.url().optional(),

    /** Switch for the MCP endpoint (`/v1/mcp`). Off, it answers 503, so an environment opts in. */
    MCP_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),

    /** The public address of this API, as AI apps reach it (for example `https://api-dev.roee.fyi`). Set together with
     *  `MCP_ENABLED`, it turns on OAuth sign-in for the MCP endpoint (`/v1/oauth`, `/.well-known/oauth-*`); unset, those
     *  routes answer 404 and an AI app connects with a pasted access token. */
    PUBLIC_API_URL: z.url().optional(),

    /** Turns on `/v1/simulation` (a test customer's inbound messages, and sends to `+999…` numbers skipped instead of
     *  reaching Meta); callers prove it with this value. Unset, the endpoint answers 404. Development only: never set
     *  it where real customers write. */
    SIMULATION_TOKEN: z.string().min(32).optional(),

    /** Reset buttons that wipe conversations, customers, appointments, projects or payments (`/v1/dev-tools`). Only the
     *  development deployment sets it; production must leave it unset. */
    DEV_TOOLS_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),

    /** A hard ceiling, in USD, on what the language model may cost in total (all calls, counted in Redis). When it is
     *  reached every model call is refused until the counter is reset. Set it for live tests; unset means no ceiling. */
    MODEL_BUDGET_USD: z.coerce.number().positive().optional(),

    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),

    JWT_SECRET: z.string().min(32),
    ENCRYPTION_KEY: z
      .string()
      .refine(
        (v) => Buffer.from(v, 'base64').length === 32,
        'must be 32 bytes, base64-encoded',
      ),

    S3_ENDPOINT: z.url(),
    S3_REGION: z.string().min(1),
    S3_BUCKET: z.string().min(1),
    S3_ACCESS_KEY: z.string().min(1),
    S3_SECRET_KEY: z.string().min(1),
    /** Where clients download from, when that differs from `S3_ENDPOINT` (e.g. the API reaches storage on a private
     *  network name while apps use the public HTTPS domain). Signed links are made for this address. */
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    /** Self-hosted S3 services (RustFS, MinIO) need path-style addressing; managed ones accept either. */
    S3_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),

    // Optional: universal links (iOS) and app links (Android) files. A route answers 404 until set.
    APPLE_TEAM_ID: z.string().optional(),
    IOS_BUNDLE_ID: z.string().optional(),
    ANDROID_PACKAGE: z.string().optional(),
    /** Comma-separated SHA-256 fingerprints of the Android signing certificates. */
    ANDROID_CERT_SHA256: z.string().optional(),

    /** Passkeys (WebAuthn). The RP ID is the host that serves the association files (no scheme, no port); the origins are the
     *  web app's origin and, for Android, `android:apk-key-hash:<base64url SHA-256 of the signing certificate>`, comma-separated.
     *  Without both, the passkey routes answer 503. */
    WEBAUTHN_RP_ID: z.string().optional(),
    WEBAUTHN_ORIGINS: z.string().optional(),

    /** Web Push (VAPID). Without the key pair, web push is skipped silently. Generate with `npx web-push generate-vapid-keys`. */
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    VAPID_SUBJECT: z.string().default('mailto:admin@inkmind.io'),
    /** Push to the Android and iOS apps through Firebase Cloud Messaging (HTTP v1). Both are needed; without them FCM
     *  devices are skipped silently. `FCM_SERVICE_ACCOUNT_JSON` is the service account key file, as one line of JSON. */
    FCM_PROJECT_ID: z.string().optional(),
    FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),

    /** WhatsApp Cloud API. Without them the bot and the webhook stay off (the webhook answers 403). */
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
    WHATSAPP_ACCESS_TOKEN: z.string().optional(),
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
    /** Signs every inbound webhook (X-Hub-Signature-256); without it nothing inbound is accepted. */
    WHATSAPP_APP_SECRET: z.string().optional(),
    WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().optional(),
    /** Base URL of the Graph API; unset means Meta's. Only `pnpm dev:flow` sets it, to a local fake. */
    WHATSAPP_GRAPH_URL: z.url().optional(),

    /** The customer bot. Without a key an AI turn fails and staff is told. */
    ANTHROPIC_API_KEY: z.string().optional(),
    /** The customer bot's wording (Google Gemini, BC-182). Without a key no reply can be worded and staff is told. The key's
     *  Google project must have billing on: without it Google may use customers' messages to improve its products. */
    GEMINI_API_KEY: z.string().optional(),
    /** Base URL of the Gemini API; unset means Google's. Only `pnpm dev:flow` sets it, to a local fake. */
    GEMINI_BASE_URL: z.url().optional(),
    /** The costs page's Claude figures (BC-074): an Admin key (`sk-ant-admin01-...`) of the Anthropic Console organization.
     *  Without it the page says Claude is not connected. */
    ANTHROPIC_ADMIN_KEY: z.string().optional(),
    /** Voice-note transcription (Groq Whisper). Without it voice notes keep an empty body. */
    GROQ_API_KEY: z.string().optional(),

    /** Shared secret of the Google Form webhook (health declarations). Required in production. */
    HEALTH_DECLARATION_WEBHOOK_SECRET: z.string().optional(),

    /** Google Calendar (per-artist OAuth). Without them the connect endpoint answers 503 and nothing syncs. */
    GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
    GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),
    /** The API's own callback, `https://<api>/v1/google-calendar/oauth/callback`, registered in Google Cloud Console. */
    GOOGLE_OAUTH_REDIRECT_URI: z.url().optional(),
    /** Sign-in with Google: the API's own callback, `https://<api>/v1/auth/google/callback`, registered on the same
     *  OAuth client. Without it the Google sign-in routes answer 503. */
    GOOGLE_AUTH_REDIRECT_URI: z.url().optional(),
    /** The address whose first Google sign-in creates the studio's owner, read only while no staff exists. */
    OWNER_EMAIL: z.string().trim().toLowerCase().pipe(z.email()).optional(),
    /** How customers pay the deposit, for a new studio's settings. Read once, when the settings are created; from then
     *  on the studio edits it in the app. Kept out of the repository because it holds a phone number and a bank account. */
    STUDIO_PAYMENT_INSTRUCTIONS: z.string().trim().max(2000).optional(),

    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USERNAME: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    SMTP_FROM_ADDRESS: z.string().optional(),
    /** Development and tests: each mail is also written here as a JSON file, so a runner can read a sign-in code.
     *  Refused in production. */
    MAIL_OUTBOX_DIR: z.string().min(1).optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    // Signing in needs a mailed code, so mail that is only logged would lock everyone out.
    for (const key of [
      'SMTP_HOST',
      'SMTP_USERNAME',
      'SMTP_PASSWORD',
      'SMTP_FROM_ADDRESS',
    ] as const)
      if (!env[key])
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'required in production: sign-in codes are sent by mail',
        });
    if (env.MAIL_OUTBOX_DIR)
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_OUTBOX_DIR'],
        message: 'must not be set in production',
      });
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment:\n${issues}`);
  }
  return parsed.data;
}
