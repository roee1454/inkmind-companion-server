/**
 * Every `code` the API can answer with, its HTTP status, and the Hebrew message sent when the throw site gives
 * none. A site with a more specific text, or one built from values, passes it to `domainError` as the second
 * argument. `check:structure` fails on a code that is used here but not listed, and on one that is listed but
 * referenced nowhere.
 */
export const ERRORS = {
  access_token_not_found: { status: 404, message: 'הטוקן לא נמצא.' },
  account_inactive: { status: 401, message: 'החשבון אינו פעיל.' },
  appointment_not_found: { status: 404, message: 'התור לא נמצא.' },
  artist_not_available: {
    status: 409,
    message: 'המקעקע לא פנוי בזמן הזה.',
  },
  artist_unchanged: { status: 409, message: 'זה כבר המקעקע של התור.' },
  attachment_too_large: {
    status: 413,
    message: 'הקובץ גדול מדי לשליחה בוואטסאפ (עד 25MB).',
  },
  blacklist_note_required: {
    status: 400,
    message: 'כשהסיבה היא "סיבה אחרת" צריך לכתוב מה קרה.',
  },
  closure_not_found: { status: 404, message: 'יום הסגירה לא נמצא.' },
  completion_requires_final_price: {
    status: 400,
    message:
      'כדי לסמן סשן כ"הושלם" יש לסגור אותו עם מחיר סופי — כפתור "סגירת סשן" בחלון התור.',
  },
  code_invalid: {
    status: 401,
    message: 'הקוד שגוי או שפג תוקפו. בקשו קוד חדש.',
  },
  code_rate_limited: {
    status: 429,
    message: 'נשלחו יותר מדי קודים. נסו שוב בעוד כמה דקות.',
  },
  consultation_not_closable: {
    status: 400,
    message: 'פגישת ייעוץ לא נסגרת עם מחיר סופי — מסמנים אותה כהושלמה.',
  },
  conversation_not_found: { status: 404, message: 'השיחה לא נמצאה.' },
  conversation_blocked: {
    status: 409,
    message: 'הלקוח חסום. יש לבטל את החסימה קודם.',
  },
  pin_limit_reached: { status: 409, message: 'אפשר להצמיד עד 3 שיחות. בטלו הצמדה אחת ונסו שוב.' },
  message_not_reactable: { status: 409, message: 'אי אפשר להגיב להודעה הזו: היא לא הגיעה ללקוח.' },
  cost_month_in_future: { status: 400, message: 'החודש הזה עוד לא התחיל.' },
  pause_in_past: { status: 400, message: 'זמן סיום ההשהיה צריך להיות בעתיד.' },
  parked_question_not_found: { status: 404, message: 'השאלה לא נמצאה.' },
  parked_question_not_open: { status: 409, message: 'כבר ענו על השאלה הזו.' },
  parked_answer_message_invalid: { status: 400, message: 'ההודעה שנבחרה אינה הודעת צוות בשיחה הזו.' },
  simulation_run_open: { status: 409, message: 'כבר יש ריצת בדיקה פתוחה. עצרו אותה לפני שפותחים חדשה.' },
  simulation_run_required: { status: 409, message: 'אין ריצת בדיקה פתוחה: לא נפתחה, נעצרה או שהתקציב שלה נגמר.' },
  bot_settings_invalid: { status: 400, message: 'הגדרות הבוט אינן תקינות.' },
  bot_card_not_open: { status: 409, message: 'הכרטיס כבר טופל.' },
  bot_card_action_invalid: {
    status: 400,
    message: 'הפעולה לא מתאימה לכרטיס הזה.',
  },
  bot_draft_not_pending: {
    status: 409,
    message: 'הטיוטה כבר נשלחה, נמחקה או הוחלפה בטיוטה חדשה.',
  },
  conversation_without_phone: {
    status: 409,
    message: 'לתור הזה אין לקוח עם מספר טלפון תקין.',
  },
  customer_has_no_conversation: {
    status: 409,
    message: 'ללקוח אין שיחת וואטסאפ. אפשר לשלוח הערכה אחרי שנפתחת שיחה.',
  },
  customer_has_open_request: {
    status: 409,
    message:
      'הבוט כבר באמצע קביעת תור עם הלקוח. אם הבקשה מחכה לכם, היא במסך "החלטות".',
  },
  customer_not_found: { status: 404, message: 'הלקוח לא נמצא.' },
  customer_or_phone_required: {
    status: 400,
    message: 'יש לבחור לקוח/ה או להזין מספר טלפון.',
  },
  deposit_amount_required: {
    status: 400,
    message: 'נא להזין סכום מקדמה תקין (גדול מ-0).',
  },
  dev_tools_disabled: {
    status: 403,
    message: 'כלי הפיתוח כבויים בסביבה זו.',
  },
  device_not_found: { status: 404, message: 'המכשיר לא נמצא.' },
  email_taken: { status: 409, message: 'כתובת אימייל זו כבר קיימת במערכת.' },
  empty_message: { status: 400, message: 'גוף ההודעה ריק.' },
  faq_not_found: { status: 404, message: 'השאלה לא נמצאה.' },
  file_required: { status: 400, message: 'לא נבחר קובץ.' },
  file_too_large: { status: 413, message: 'הקובץ גדול מדי (עד 5MB).' },
  final_price_required: {
    status: 400,
    message: 'יש להזין מחיר סופי, או לסמן "ללא חיוב".',
  },
  forbidden: { status: 403, message: 'אין לך הרשאה לבצע פעולה זו.' },
  oauth_client_invalid: {
    status: 400,
    message: 'בקשת החיבור אינה תקינה. נסו להתחבר שוב מהעוזר.',
  },
  mcp_disabled: { status: 503, message: 'שרת ה-MCP כבוי בסביבה זו.' },
  google_handoff_invalid: {
    status: 401,
    message: 'הכניסה עם Google פגה או אינה תקינה. נסו להתחבר שוב.',
  },
  google_signin_not_configured: {
    status: 503,
    message: 'הכניסה עם Google עדיין לא הוגדרה בשרת.',
  },
  google_not_configured: {
    status: 503,
    message: 'חיבור יומן גוגל עדיין לא הוגדר בשרת.',
  },
  hebcal_unavailable: {
    status: 502,
    message: 'שירות החגים אינו זמין כרגע. נסו שוב מאוחר יותר.',
  },
  holiday_not_found: { status: 404, message: 'החג לא נמצא.' },
  invalid_cursor: { status: 400, message: 'מצביע העמוד אינו תקין.' },
  invalid_phone: { status: 400, message: 'מספר טלפון לא תקין.' },
  invalid_webhook_secret: {
    status: 401,
    message: 'Unauthorized: Invalid or missing webhook secret',
  },
  invite_already_accepted: {
    status: 410,
    message: 'הזמנה זו כבר מומשה בעבר. נא להתחבר עם הסיסמה שנקבעה.',
  },
  invite_expired: {
    status: 410,
    message: 'פג תוקף ההזמנה. אנא פנה למנהל הסטודיו לקבלת קישור חדש.',
  },
  invite_not_found: { status: 404, message: 'הזמנה לא נמצאה או שאינה תקינה.' },
  invite_not_pending: {
    status: 409,
    message: 'ההזמנה כבר מומשה. ניתן לאפס את הסיסמה במקום.',
  },
  last_owner: {
    status: 409,
    message: 'חייב להישאר לפחות בעלים פעיל אחד בסטודיו.',
  },
  media_not_found: { status: 404, message: 'לא נמצא קובץ להודעה.' },
  message_not_found: { status: 404, message: 'ההודעה לא נמצאה.' },
  notification_not_found: { status: 404, message: 'ההתראה לא נמצאה.' },
  onboarding_incomplete: {
    status: 409,
    message: 'לא ניתן לסיים עדיין את ההגדרה.',
  },
  setup_step_required: {
    status: 400,
    message: 'אי אפשר לדלג על הצעד הזה: בלעדיו הבוט לא יכול לקבוע תורים.',
  },
  setup_not_ready: {
    status: 409,
    message: 'אפשר להסתיר את הכנת הסטודיו רק אחרי שהבוט יכול לקבוע תורים.',
  },
  past_chat_not_found: { status: 404, message: 'השיחה מהעבר לא נמצאה.' },
  phone_taken: {
    status: 409,
    message: 'מספר טלפון כבר קיים במערכת (חייב להיות ייחודי).',
  },
  project_already_completed: { status: 409, message: 'הפרויקט כבר הושלם.' },
  project_already_lost: { status: 409, message: 'הפרויקט כבר מסומן כאבוד.' },
  project_already_open: { status: 409, message: 'הפרויקט כבר פתוח.' },
  project_customer_mismatch: {
    status: 400,
    message: 'אפשר להעביר תור רק לפרויקט של אותו לקוח.',
  },
  project_has_active_appointments: {
    status: 409,
    message:
      'לפרויקט יש תור עתידי פעיל. יש לבטל אותו לפני שמסמנים את הפרויקט כאבוד.',
  },
  project_has_session: {
    status: 409,
    message: 'בפרויקט כבר יש סשן, אז אין מה לשלוח הערכה חדשה.',
  },
  project_is_lost: {
    status: 409,
    message: 'הפרויקט מסומן כאבוד. יש לפתוח אותו מחדש קודם.',
  },
  project_not_found: {
    status: 404,
    message: 'הפרויקט כבר לא קיים. רעננו את הדף.',
  },
  quote_range_invalid: {
    status: 400,
    message: 'המחיר המינימלי גבוה מהמקסימלי.',
  },
  refresh_token_required: {
    status: 400,
    message: 'חסר אסימון רענון.',
  },
  passkeys_not_configured: {
    status: 503,
    message: 'כניסה ביומטרית אינה מוגדרת בשרת.',
  },
  passkey_challenge_invalid: {
    status: 401,
    message: 'הבקשה פגה. נסו שוב.',
  },
  passkey_invalid: {
    status: 401,
    message: 'האימות הביומטרי נכשל.',
  },
  passkey_not_found: { status: 404, message: 'המפתח לא נמצא.' },
  refresh_invalid: { status: 401, message: 'ההתחברות פגה. יש להתחבר מחדש.' },
  session_already_closed: { status: 409, message: 'הסשן כבר נסגר.' },
  session_cancelled: { status: 409, message: 'אי אפשר לסגור סשן שבוטל.' },
  staff_inactive: { status: 409, message: 'איש הצוות אינו פעיל.' },
  staff_not_found: { status: 404, message: 'איש הצוות לא נמצא.' },
  status_change_not_allowed: {
    status: 409,
    message: 'לא ניתן לשנות את סטטוס התור.',
  },
  time_block_not_found: { status: 404, message: 'החסימה לא נמצאה.' },
  token_invalid: { status: 401, message: 'ההתחברות פגה. יש להתחבר מחדש.' },
  touch_up_days_required: {
    status: 400,
    message: 'מדיניות הפרויקט אינה תקינה.',
  },
  unauthorized: { status: 401, message: 'נדרשת התחברות.' },
  unsupported_image: {
    status: 415,
    message: 'ניתן להעלות תמונות PNG, JPEG או WebP בלבד.',
  },
  template_not_found: { status: 404, message: 'התבנית לא קיימת.' },
  template_submit_failed: { status: 502, message: 'מטא לא קיבלה את הנוסח.' },
  template_wording_invalid: { status: 400, message: 'הנוסח לא עומד בכללים של מטא.' },
  template_wording_not_approved: {
    status: 409,
    message: 'אפשר להשתמש רק בנוסח שמטא אישרה כהודעת שירות.',
  },
  template_wording_not_found: { status: 404, message: 'הנוסח לא נמצא.' },
  template_wording_waiting: {
    status: 409,
    message: 'נוסח אחר של התבנית הזאת כבר מחכה לאישור של מטא. אפשר לבטל אותו או לחכות לתשובה.',
  },
  validation_failed: { status: 400, message: 'הנתונים שנשלחו אינם תקינים.' },
  voice_note_too_large: { status: 413, message: 'ההקלטה ארוכה מדי (עד 16MB).' },
  voice_note_unreadable: {
    status: 415,
    message: 'לא הצלחתי לקרוא את ההקלטה. כדאי להקליט שוב.',
  },
  waitlist_entry_not_found: { status: 404, message: 'הרשומה ברשימת ההמתנה לא נמצאה.' },
  waitlist_entry_not_waiting: { status: 409, message: 'הלקוח כבר לא ברשימת ההמתנה.' },
  whatsapp_connection_failed: {
    status: 502,
    message: 'בדיקת החיבור לוואטסאפ נכשלה.',
  },
  whatsapp_not_configured: {
    status: 409,
    message:
      'WhatsApp לא מוגדר: חסרים משתני הסביבה WHATSAPP_PHONE_NUMBER_ID או WHATSAPP_ACCESS_TOKEN.',
  },
  whatsapp_send_failed: { status: 502, message: 'שליחת הודעת וואטסאפ נכשלה.' },
  whatsapp_window_closed: {
    status: 409,
    message:
      'חלון 24 השעות של וואטסאפ נסגר — אי אפשר לשלוח מענה יזום של הבוט עד שהלקוח ישלח הודעה חדשה.',
  },
  // Rendered by ProblemDetailsFilter for exceptions that carry no code of their own; the message is not sent.
  bad_request: { status: 400, message: 'הבקשה אינה תקינה.' },
  conflict: { status: 409, message: 'הפעולה מתנגשת עם המצב הנוכחי.' },
  error: { status: 500, message: 'אירעה שגיאה.' },
  internal_error: { status: 500, message: 'אירעה שגיאה בשרת.' },
  not_found: { status: 404, message: 'המשאב לא נמצא.' },
  rate_limited: {
    status: 429,
    message: 'יותר מדי ניסיונות. נסו שוב מאוחר יותר.',
  },
  unprocessable: { status: 422, message: 'לא ניתן לעבד את הבקשה.' },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERRORS;

export const ERROR_CODES = Object.keys(ERRORS) as [ErrorCode, ...ErrorCode[]];
