/** Where a customer came from, as the bot and the webhook can tell. Stored as free text on the customer. */
export type CustomerSource =
  | 'instagram'
  | 'tiktok'
  | 'facebook'
  | 'google'
  | 'website'
  | 'referral'
  | 'walk-in'
  | 'unknown';

/** Hebrew display names, used by the analytics breakdown. */
export const SOURCE_LABELS: Record<CustomerSource, string> = {
  instagram: 'אינסטגרם',
  tiktok: 'טיקטוק',
  facebook: 'פייסבוק',
  google: 'גוגל',
  website: 'אתר',
  referral: 'המלצה / מפה לאוזן',
  'walk-in': 'ווק-אין / סטודיו',
  unknown: 'לא ידוע',
};
