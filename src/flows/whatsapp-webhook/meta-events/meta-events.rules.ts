// What staff are told about the WhatsApp events that are not a customer's message (BC-078).

const WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * WhatsApp's 24-hour reply window counts from when the customer wrote (Meta's timestamp), not from when the webhook
 * reached us: a retry can arrive hours late, and a window counted from then says the bot may write when Meta refuses.
 */
export function windowExpiry(now: Date, sentAt: Date): Date {
  return new Date(Math.min(now.getTime(), sentAt.getTime()) + WINDOW_MS);
}

/** Meta's error codes that a staff member can act on, in their words. */
const DELIVERY_REASONS: Record<number, string> = {
  131047: 'עברו יותר מ-24 שעות מההודעה האחרונה של הלקוח, ואפשר לשלוח לו רק תבנית מאושרת',
  131026: 'הלקוח לא יכול לקבל את ההודעה (אין לו וואטסאפ במספר הזה, או שהאפליקציה שלו ישנה)',
  131049: 'מטא עצרה את ההודעה כדי לא להציף את הלקוח בהודעות',
  131050: 'הלקוח ביקש לא לקבל הודעות שיווקיות מהעסק',
  131056: 'נשלחו יותר מדי הודעות ללקוח הזה בזמן קצר',
  131042: 'יש בעיית תשלום בחשבון הוואטסאפ של העסק במטא',
  131031: 'החשבון העסקי בוואטסאפ נחסם או הוגבל',
  131053: 'הקובץ לא עלה לוואטסאפ (סוג או גודל שאינם נתמכים)',
  132001: 'התבנית לא קיימת בשפה הזו או שעדיין לא אושרה',
  132015: 'התבנית הושהתה בגלל איכות נמוכה',
  132016: 'התבנית בוטלה בגלל איכות נמוכה',
};

export interface DeliveryError {
  code?: number;
  title?: string;
  message?: string;
  error_data?: { details?: string };
}

/** The failure as stored on the message: code, Meta's title and its details. */
export function deliveryErrorText(error: DeliveryError | undefined): string | undefined {
  if (!error) return undefined;
  const text = [error.code, error.title, error.message ?? error.error_data?.details].filter(Boolean).join(' — ');
  return text || undefined;
}

/** What staff read when a message to a customer did not arrive. */
export function failedDeliveryNotice(input: { customer: string; byBot: boolean; error: DeliveryError | undefined }): { title: string; message: string } {
  const reason = (input.error?.code && DELIVERY_REASONS[input.error.code]) || input.error?.title || 'מטא לא מסרה את הסיבה';
  const who = input.byBot ? 'הודעה של הבוט' : 'הודעה';
  return {
    title: 'הודעה ללקוח לא נמסרה',
    message: `${who} ל${input.customer} לא הגיעה אליו: ${reason}.`,
  };
}

/** The handoff's explanation when the bot's own message failed (staff handoffs always say why). */
export function failedDeliveryHandoff(error: DeliveryError | undefined): string {
  const reason = (error?.code && DELIVERY_REASONS[error.code]) || error?.title || 'סיבה לא ידועה';
  return `הודעה של הבוט לא נמסרה ללקוח (${reason}). הלקוח לא קיבל את התשובה, וצריך לחזור אליו.`;
}

type Notice = { title: string; message: string; type: 'warning' | 'error' | 'info' };

/** The account fields this server listens to; the rest (history sync, app state) are not about staff work. */
const ACCOUNT_FIELDS = new Set([
  'account_update',
  'account_alerts',
  'phone_number_quality_update',
  'message_template_status_update',
  'message_template_quality_update',
  'template_category_update',
]);

/** Whether an account change is worth keeping in the WhatsApp error log. */
export function isAccountField(field: string): boolean {
  return ACCOUNT_FIELDS.has(field);
}

/**
 * What staff are told about a change to the account, a template or the number's quality. Null when nothing needs
 * them (a template approved, the number's limit raised).
 */
export function accountNotice(change: { field: string; event: string | null; details: Record<string, string> }): Notice | null {
  const d = change.details;
  const template = d.message_template_name ? `"${d.message_template_name}"${d.message_template_language ? ` (${d.message_template_language})` : ''}` : 'תבנית';
  switch (change.field) {
    case 'message_template_status_update':
      if (change.event === 'APPROVED' || change.event === 'PENDING' || change.event === 'IN_APPEAL') return null;
      return {
        title: 'שינוי בתבנית וואטסאפ',
        message: `התבנית ${template} במצב ${change.event ?? 'לא ידוע'}${d.reason && d.reason !== 'NONE' ? ` (${d.reason})` : ''}. הודעות שנשלחות בה לא יגיעו ללקוחות עד שתתוקן.`,
        type: 'warning',
      };
    case 'template_category_update': {
      const category = d.new_category ?? d.correct_category;
      if (!category || category === 'UTILITY' || category === 'AUTHENTICATION') return null;
      return {
        title: 'מטא שינתה קטגוריה של תבנית',
        message: `התבנית ${template} סווגה כ-${category}. כל התבניות צריכות להיות שירות (UTILITY): צריך לנסח אותה מחדש.`,
        type: 'warning',
      };
    }
    case 'message_template_quality_update':
      return d.new_quality_score === 'RED'
        ? { title: 'איכות נמוכה לתבנית וואטסאפ', message: `לתבנית ${template} יש איכות נמוכה במטא, והיא עלולה להיעצר.`, type: 'warning' }
        : null;
    case 'phone_number_quality_update':
      if (change.event === 'UPGRADE' || change.event === 'UNFLAGGED' || change.event === 'ONBOARDING') return null;
      return {
        title: 'ירידה באיכות מספר הוואטסאפ',
        message: `מטא סימנה את מספר הוואטסאפ של הסטודיו (${change.event ?? 'שינוי'}${d.current_limit ? `, מגבלה ${d.current_limit}` : ''}). לקוחות חוסמים או מדווחים על ההודעות.`,
        type: 'warning',
      };
    case 'account_update':
    case 'account_alerts':
      if (change.event === 'VERIFIED_ACCOUNT' || change.event === 'PARTNER_ADDED') return null;
      return {
        title: 'עדכון בחשבון הוואטסאפ של הסטודיו',
        message: `מטא שלחה עדכון לחשבון: ${change.event ?? d.alert_type ?? 'לא ידוע'}${d.alert_description ? `. ${d.alert_description}` : ''}. כדאי לבדוק ב-WhatsApp Manager.`,
        type: change.event === 'ACCOUNT_VIOLATION' || change.event === 'DISABLED_UPDATE' || change.event === 'BAN' ? 'error' : 'warning',
      };
    default:
      return null;
  }
}

const ECHO_LABELS: Record<string, string> = {
  image: '[תמונה]',
  video: '[סרטון]',
  document: '[קובץ]',
  audio: '[הודעה קולית]',
  sticker: '[מדבקה]',
  location: '[מיקום]',
  contacts: '[איש קשר]',
};

/**
 * What the conversation shows of a message the studio sent from the WhatsApp Business app. Its file is not fetched, so
 * a picture is a labelled line (with its caption) and never an empty frame.
 */
export function echoBody(type: string, body: string): string {
  const text = body.trim();
  if (type === 'text') return text;
  const label = ECHO_LABELS[type] ?? `[${type}]`;
  return `${label} ${text}`.trim() + ' (נשלח מהטלפון)';
}

/** What staff read when a customer moved to another WhatsApp number. */
export function identityNotice(input: { customer: string; next: string; conflict: string | null }): { title: string; message: string } {
  if (input.conflict)
    return {
      title: 'לקוח החליף מספר וואטסאפ',
      message: `${input.customer} עבר למספר ${input.next}, אבל המספר הזה כבר שייך ללקוח אחר (${input.conflict}). צריך לאחד את שני הכרטיסים ידנית.`,
    };
  return { title: 'לקוח החליף מספר וואטסאפ', message: `${input.customer} עבר למספר ${input.next}. הכרטיס וההיסטוריה שלו עברו איתו.` };
}
