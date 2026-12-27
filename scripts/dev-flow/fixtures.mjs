// The data every scenario draws from. Fixed values, so two runs are comparable; phones are in the
// fictional 555-01xx range, which cannot belong to a real person.

export const users = {
  owner: { name: 'דנה כהן', email: 'owner@flow.test', phone: '0501234567' },
  artist: { name: 'נועה לוי', email: 'artist@flow.test' },
};

export const studio = {
  name: 'סטודיו דיו',
  portfolioUrl: 'https://instagram.com/studio.dio',
  paymentInstructions: 'ביט למספר 050-1234567',
  depositAmount: 200,
  healthDeclarationFormUrl: 'https://forms.example.test/health-declaration',
  /** Sunday to Thursday, 10:00 to 18:00. */
  workHours: [0, 1, 2, 3, 4].map((dayOfWeek) => ({ dayOfWeek, startTime: '10:00', endTime: '18:00' })),
};

export const customers = {
  dana: { name: 'דנה לוי', phone: '+15555550101', source: 'instagram' },
  yossi: { name: 'יוסי אברהם', phone: '+15555550102', source: 'tiktok', isVip: true },
  maya: { name: 'מאיה כץ', phone: '+15555550103', source: 'friend' },
};

/** A lead who writes first on WhatsApp (no customer record yet). Digits only: that is how Meta sends them. */
export const lead = { phone: '15555550111', name: 'רוני שחר', firstMessage: 'היי, אשמח לקבוע קעקוע קטן על היד' };

export const faq = [
  { question: 'כמה זה עולה?', answer: 'המחיר תלוי בגודל ובפירוט. קעקוע קטן מתחיל ב-500 ש"ח.' },
  { question: 'האם צריך מקדמה?', answer: 'כן, מקדמה של 200 ש"ח שמקזזים מהמחיר הסופי.' },
];

/** What staff quote a customer. */
export const quote = { priceMinIls: 600, priceMaxIls: 900, depositAmount: 200 };

export const closures = [
  { date: '2027-04-22', reason: 'פסח' },
  { date: '2027-04-23', reason: 'פסח' },
];

/** Hebrew texts the scripted model says. */
/** What the fake phraser writes (the engine decides what to say, the model only words it). No amounts: the guard drops a value the facts don't hold. */
export const botReplies = {
  greeting: 'היי רוני, שמח שפנית. ספר לי עוד על הקעקוע שחשבת עליו',
  details: 'מעולה, תודה. איזה גודל בערך חשבת?',
  afterTakeover: 'תודה שחיכית, אני כאן',
};

/** What the fake interpreter reads from a message: the engine's reading shape (interpret/interpretation.rules.ts). */
export const reading = (fields) => ({
  intent: 'other',
  confidence: 'high',
  kind: null,
  artist: null,
  option: null,
  description: null,
  placement: null,
  size: null,
  bigPiece: false,
  slotText: null,
  availability: null,
  question: null,
  faq: null,
  otherFaqs: [],
  otherQuestion: null,
  participant: null,
  withSelf: false,
  gender: null,
  style: null,
  source: null,
  ...fields,
});
/** One engine turn for the fake model: the interpreter's reading, then the phraser's JSON. */
export const engineTurn = (fields, message) => [
  { text: JSON.stringify(reading(fields)) },
  { text: JSON.stringify({ messages: [message], parked: null }) },
];

export const inDays = (n, hour = 9) => {
  const d = new Date(Date.now() + n * 864e5);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
