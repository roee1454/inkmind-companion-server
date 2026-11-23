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
