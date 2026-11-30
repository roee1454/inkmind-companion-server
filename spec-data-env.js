// Every environment variable the server reads, explained. The list must match src/platform/config/env.schema.ts
// and .env.example: `pnpm spec:build` fails when a variable is in one and not in the others.
//
// req: always   = the server does not start without it
//      prod     = required when NODE_ENV=production
//      feature  = the server starts, but the named feature stays off or fails without it
//      optional = has a default, or only changes behavior in a special setup
window.SPEC = window.SPEC || {};

window.SPEC.envGroups = {
  server: 'השרת',
  data: 'מסד נתונים ותורים',
  security: 'אבטחה',
  files: 'אחסון קבצים (S3)',
  mail: 'דואר יוצא',
  whatsapp: 'וואטסאפ (Meta)',
  ai: 'בינה מלאכותית',
  google: 'Google Calendar',
  health: 'הצהרת בריאות',
  push: 'התראות דחיפה',
  links: 'קישורים לאפליקציה (universal links)',
};

window.SPEC.envReq = {
  always: 'חובה',
  prod: 'חובה בייצור',
  feature: 'חובה לפיצ׳ר',
  optional: 'אופציונלי',
};

const E = (k, group, req, he, en, ex, o = {}) => ({ k, group, req, he, en, ex, ...o });

window.SPEC.envDocs = [
  E('NODE_ENV', 'server', 'optional', 'מצב הרצה: development, test או production. production מחייב הגדרות דואר ואוסר MAIL_OUTBOX_DIR.', 'Run mode. `production` requires the SMTP variables and refuses MAIL_OUTBOX_DIR.', 'development', { def: 'development' }),
  E('PORT', 'server', 'optional', 'הפורט שהשרת מאזין לו.', 'Port the API listens on.', '3000', { def: '3000' }),
  E('TZ', 'server', 'optional', 'אזור הזמן של התהליך. הבוט מחשב תאריכים ושעות לפיו, ולכן חייב להיות Asia/Jerusalem (ברירת המחדל UTC תטעה בשעות).', 'Process time zone. The bot computes dates and slots in it, so set Asia/Jerusalem; the default UTC gives wrong hours.', 'Asia/Jerusalem', { def: 'UTC' }),
  E('APP_URL', 'server', 'always', 'הכתובת הציבורית של אפליקציית Companion. קישורי הזמנה במייל וחזרה מ-Google נבנים ממנה.', 'Public base URL of the Companion app: mailed links and the Google return page are built from it.', 'http://localhost:3000'),
  E('WEB_ORIGIN', 'server', 'optional', 'המקור (origin) של גרסת הווב. מפעיל CORS עם עוגיות ועוגיית רענון. בלי זה אין מצב ווב.', 'Origin of the web app. Turns on CORS with credentials and the refresh-token cookie; unset means no web mode.', 'http://localhost:8080'),

  E('DATABASE_URL', 'data', 'always', 'חיבור ל-PostgreSQL. בפיתוח: המסד המקומי של pnpm db:up.', 'PostgreSQL connection string. Locally: the database that `pnpm db:up` starts.', 'postgresql://inkmind:inkmind@localhost:5442/inkmind?schema=public'),
  E('REDIS_URL', 'data', 'always', 'חיבור ל-Redis: תורי עבודה (תשובות הבוט, הודעות מחזור חיים, אירועי Google) ונעילות.', 'Redis connection: job queues (bot turns, lifecycle messages, Google events) and locks.', 'redis://localhost:6392'),

  E('JWT_SECRET', 'security', 'always', 'חותם את אסימוני הגישה (לפחות 32 תווים). החלפה מנתקת את כל המשתמשים.', 'Signs access tokens, at least 32 characters. Changing it signs everyone out. Generate: openssl rand -base64 48', 'change-me-change-me-change-me-change-me'),
  E('ENCRYPTION_KEY', 'security', 'always', 'מצפין את אסימוני Google במסד. בדיוק 32 בתים ב-base64. החלפה הופכת את האסימונים השמורים לבלתי קריאים, ואז כל מקעקע מתחבר ל-Google מחדש.', '32 bytes, base64. Encrypts Google OAuth tokens at rest; changing it makes the stored ones unreadable. Generate: openssl rand -base64 32', ''),

  E('S3_ENDPOINT', 'files', 'always', 'כתובת שירות האחסון שהשרת פונה אליו (RustFS מקומי, או שירות מנוהל).', 'Address of the object store the API talks to (RustFS locally, a managed service in production).', 'http://localhost:9002'),
  E('S3_REGION', 'files', 'always', 'אזור האחסון. בשירותים עצמאיים כמו RustFS אפשר us-east-1.', 'Storage region; `us-east-1` is fine for self-hosted stores.', 'us-east-1'),
  E('S3_BUCKET', 'files', 'always', 'שם הדלי. השרת יוצר אותו אם הוא חסר. דלי נפרד לכל סביבה.', 'Bucket name; created at start when missing. One bucket per environment.', 'inkmind'),
  E('S3_ACCESS_KEY', 'files', 'always', 'מזהה הגישה לאחסון.', 'Storage access key.', 'inkmind'),
  E('S3_SECRET_KEY', 'files', 'always', 'הסוד של האחסון.', 'Storage secret key.', 'inkmind-dev-secret'),
  E('S3_FORCE_PATH_STYLE', 'files', 'optional', 'כתובות בסגנון נתיב. נדרש ב-RustFS וב-MinIO, ושירותים מנוהלים מקבלים גם בלעדיו.', 'Path-style addressing; required by RustFS and MinIO, managed services accept either.', 'true', { def: 'true' }),
  E('S3_PUBLIC_ENDPOINT', 'files', 'optional', 'הכתובת שהלקוחות מורידים ממנה כשהיא שונה מזו של השרת (למשל רשת פנימית מול דומיין ציבורי). הקישורים החתומים נוצרים לה.', 'Address clients download from when it differs from S3_ENDPOINT; signed links are made for it.', ''),

  E('SMTP_HOST', 'mail', 'prod', 'שרת הדואר היוצא. קודי התחברות ואשפי הזמנה נשלחים דרכו, ולכן בלעדיו בייצור אף אחד לא נכנס.', 'Outgoing mail server. Sign-in codes go through it, so without it nobody can sign in in production.', ''),
  E('SMTP_PORT', 'mail', 'optional', 'פורט הדואר היוצא.', 'SMTP port.', '587', { def: '587' }),
  E('SMTP_USERNAME', 'mail', 'prod', 'משתמש הדואר.', 'SMTP user.', ''),
  E('SMTP_PASSWORD', 'mail', 'prod', 'סיסמת הדואר. בלי מרכאות: מרכאות נשלחות כחלק מהסיסמה.', 'SMTP password. Write it without quotes.', ''),
  E('SMTP_FROM_ADDRESS', 'mail', 'prod', 'כתובת השולח. שם השולח הוא תמיד INKMIND (קבוע בקוד).', 'Sender address. The sender name is always INKMIND (fixed in code).', ''),
  E('MAIL_OUTBOX_DIR', 'mail', 'optional', 'לפיתוח ובדיקות בלבד: כל מייל נכתב גם כקובץ JSON בתיקייה הזו כדי שסקריפט יקרא קוד כניסה. אסור בייצור.', 'Development and tests only: each mail is also written here as JSON so a runner can read a sign-in code. Refused in production.', ''),

  E('WHATSAPP_PHONE_NUMBER_ID', 'whatsapp', 'feature', 'מזהה מספר הטלפון ב-WhatsApp Cloud API. בלי הקבוצה כולה הבוט וה-webhook כבויים.', 'Phone number id in the WhatsApp Cloud API. Without the WhatsApp group the bot and webhook stay off.', ''),
  E('WHATSAPP_ACCESS_TOKEN', 'whatsapp', 'feature', 'אסימון הגישה של Meta לשליחת הודעות.', 'Meta access token used to send messages.', ''),
  E('WHATSAPP_WEBHOOK_VERIFY_TOKEN', 'whatsapp', 'feature', 'מחרוזת שבוחרים בעצמם ומזינים גם בקונסולת Meta, כדי ש-Meta תאמת את כתובת ה-webhook.', 'A string you choose and also enter in the Meta console, so Meta can verify the webhook URL.', ''),
  E('WHATSAPP_APP_SECRET', 'whatsapp', 'feature', 'סוד האפליקציה ב-Meta. חותם כל הודעה נכנסת; בלעדיו שום הודעה נכנסת לא מתקבלת.', 'Meta app secret. Signs every inbound webhook; without it nothing inbound is accepted.', ''),
  E('WHATSAPP_BUSINESS_ACCOUNT_ID', 'whatsapp', 'feature', 'מזהה חשבון העסק (WABA). משמש לרשימת התבניות המאושרות.', 'WhatsApp Business Account id; used to list approved templates.', ''),
  E('WHATSAPP_GRAPH_URL', 'whatsapp', 'optional', 'כתובת ה-Graph API. ריק פירושו Meta. רק pnpm dev:flow מגדיר אותו, לשרת מדומה מקומי.', 'Graph API base URL; unset means Meta. Only `pnpm dev:flow` sets it, to a local fake.', ''),

  E('ANTHROPIC_API_KEY', 'ai', 'feature', 'מפתח מודל השפה של הבוט. בלעדיו כל תור של הבוט נכשל והצוות מקבל התראה.', 'Key of the language model behind the bot. Without it a bot turn fails and staff is told.', ''),
  E('GROQ_API_KEY', 'ai', 'feature', 'תמלול הודעות קוליות (Whisper). בלעדיו הודעה קולית נשמרת בלי טקסט.', 'Voice-note transcription (Whisper). Without it a voice note keeps an empty body.', ''),

  E('GOOGLE_OAUTH_CLIENT_ID', 'google', 'feature', 'מזהה הלקוח ב-Google Cloud. בלי הקבוצה כל נקודת החיבור עונה 503 ושום דבר לא מסתנכרן.', 'Google Cloud OAuth client id. Without the Google group the connect endpoint answers 503 and nothing syncs.', ''),
  E('GOOGLE_OAUTH_CLIENT_SECRET', 'google', 'feature', 'הסוד של לקוח ה-OAuth.', 'OAuth client secret.', ''),
  E('GOOGLE_OAUTH_REDIRECT_URI', 'google', 'feature', 'כתובת החזרה של השרת: https://<api>/v1/google-calendar/oauth/callback. חייבת להיות רשומה בקונסולת Google לכל סביבה.', 'The API callback, `https://<api>/v1/google-calendar/oauth/callback`; must be registered in Google Cloud Console per environment.', ''),

  E('HEALTH_DECLARATION_WEBHOOK_SECRET', 'health', 'prod', 'סוד משותף עם הטופס החיצוני של הצהרת הבריאות. בייצור, בלעדיו כל שליחה נדחית.', 'Shared secret with the external health-declaration form. In production, without it every submission is rejected.', ''),

  E('VAPID_PUBLIC_KEY', 'push', 'feature', 'מפתח ציבורי להתראות ווב. חייב להישאר אותו מפתח, כי מנויים קיימים בדפדפנים קשורים אליו. בלי הזוג ההתראות לדפדפן מדולגות.', 'Web push public key. Keep it stable: existing browser subscriptions are bound to it. Without the pair web push is skipped. Generate: npx web-push generate-vapid-keys', ''),
  E('VAPID_PRIVATE_KEY', 'push', 'feature', 'המפתח הפרטי של הזוג.', 'Private key of the pair.', ''),
  E('VAPID_SUBJECT', 'push', 'optional', 'כתובת קשר שנשלחת לשירות הדחיפה (mailto:).', 'Contact address sent to the push service (mailto:).', 'mailto:admin@inkmind.io', { def: 'mailto:admin@inkmind.io' }),
  E('FCM_PROJECT_ID', 'push', 'feature', 'מזהה פרויקט Firebase להתראות לאנדרואיד ול-iPhone. צריך את שני משתני FCM יחד.', 'Firebase project id for push to the Android and iOS apps. Both FCM variables are needed.', ''),
  E('FCM_SERVICE_ACCOUNT_JSON', 'push', 'feature', 'קובץ מפתח חשבון השירות של Firebase, בשורה אחת של JSON.', 'Firebase service account key file as one line of JSON.', ''),

  E('APPLE_TEAM_ID', 'links', 'optional', 'לקישורים אוניברסליים ב-iPhone. עד שמוגדר, הנתיב עונה 404.', 'For iOS universal links. The route answers 404 until set.', ''),
  E('IOS_BUNDLE_ID', 'links', 'optional', 'מזהה האפליקציה ב-iOS.', 'iOS bundle id.', ''),
  E('ANDROID_PACKAGE', 'links', 'optional', 'שם החבילה באנדרואיד, לקישורי אפליקציה.', 'Android package name, for app links.', ''),
  E('ANDROID_CERT_SHA256', 'links', 'optional', 'טביעות SHA-256 של תעודות החתימה באנדרואיד, מופרדות בפסיק.', 'Comma-separated SHA-256 fingerprints of the Android signing certificates.', ''),
];
