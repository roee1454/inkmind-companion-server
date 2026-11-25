import type { CustomerLifecycle } from '../../../domain/customers/lifecycle/lifecycle.rules.js';

/** Hebrew labels the assistant says to staff (the Companion keeps its own copies for its screens). */
export const CUSTOMER_LIFECYCLE_LABELS: Record<CustomerLifecycle, string> = {
  lead: 'ליד',
  prospect: 'בתהליך',
  client: 'לקוח',
  returning: 'לקוח חוזר',
  dormant: 'רדום',
};

export const KIND_LABELS: Record<string, string> = {
  session: 'סשן קעקוע',
  consultation: 'פגישת ייעוץ',
  touch_up: "טאץ'-אפ",
};

export const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'ממתין',
  confirmed: 'מאושר',
  cancelled: 'בוטל',
  completed: 'הושלם',
  no_show: 'לא הגיע/ה',
};

export const LOST_REASON_LABELS: Record<string, string> = {
  price: 'מחיר',
  no_response: 'לא ענה/תה',
  chose_other_studio: 'בחר/ה סטודיו אחר',
  customer_cancelled: 'הלקוח ביטל',
  no_show: 'לא הגיע/ה',
  other: 'אחר',
};
