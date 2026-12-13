import { fromYmd } from '../../platform/common/time/date-utils.js';

const HEBREW_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

export const STUDIO_LOCATION_TEXT =
  'שוהם מרקט קומה מינוס אחת, יש חנייה בשפע במתחם INKMIND!';

export function formatHebrewDateDetails(
  dateYmd: string,
  timeSlot: string,
): {
  dayName: string;
  formattedDate: string;
  timeSlot: string;
} {
  const d = fromYmd(dateYmd);
  const dayName = HEBREW_DAYS[d.getDay()] || 'ראשון';
  const day = d.getDate();
  const month = d.getMonth() + 1;
  const formattedDate = `${day}.${month}`;

  return {
    dayName,
    formattedDate,
    timeSlot,
  };
}

export interface SketchTemplateParams {
  artistName: string;
  dateYmd: string;
  timeSlot: string;
}

export interface TattooTemplateParams {
  artistName: string;
  dateYmd: string;
  timeSlot: string;
}

export interface BookingConfirmedTemplateParams {
  artistName: string;
  dateYmd: string;
  timeSlot: string;
  studioName?: string;
}

export interface ArtistListItem {
  name: string;
  portfolioUrl?: string | null;
}

export interface ArtistsListTemplateParams {
  artists: ArtistListItem[];
}

export interface HealthDeclarationTemplateParams {
  formUrl: string;
}

/** The bot talks Hebrew and English only. */
export type CustomerLanguage = 'he' | 'en';

/**
 * The language of the customer's latest messages: Hebrew when any of them has Hebrew letters,
 * English when they only have Latin letters, Hebrew when there is nothing to tell (the studio's language).
 */
export function detectCustomerLanguage(
  texts: readonly string[],
): CustomerLanguage {
  const joined = texts.join(' ');
  if (/[\u0590-\u05FF]/.test(joined)) return 'he';
  if (/[A-Za-z]/.test(joined)) return 'en';
  return 'he';
}

export const DETERMINISTIC_TEMPLATES = {
  artistsList: ({ artists }: ArtistsListTemplateParams): string => {
    const lines = artists.map((a) => {
      const linkPart = a.portfolioUrl ? ` - תיק עבודות: ${a.portfolioUrl}` : '';
      return `${a.name}${linkPart}`;
    });
    // One artist is not a choice: no "which of them", the booking simply goes to that artist.
    if (artists.length === 1) {
      return `הקעקוע יתבצע אצל ${lines[0]} 🖤\n\nאיזה ימים נוחים לך לתאם?`;
    }
    return `יש לנו אמנים מעולים בסטודיו: 🖤\n\n${lines.join('\n')}\n\nעם מי מהם תרצה לקבוע ואיזה ימים נוחים לך?`;
  },

  healthDeclarationNotice: ({
    formUrl,
  }: HealthDeclarationTemplateParams): string => {
    return `📝 הצהרת בריאות:\nלפני שנוכל לשריין את התור במערכת, יש למלא הצהרת בריאות קצרה ומאובטחת בקישור הבא:\n${formUrl}\n\nמיד עם מילוי הטופס נמשיך לסגירת התור ביומן! 🙌`;
  },

  staffEscalated: (language: CustomerLanguage = 'he'): string => {
    if (language === 'en') {
      return 'I have passed this to the studio team. One of the artists or the studio manager will get back to you here as soon as possible! 🙏';
    }
    return 'העברתי את השיחה לבדיקת צוות הסטודיו. אחד המקעקעים או מנהל הסטודיו יחזור אליך כאן בהקדם האפשרי! 🙏';
  },

  /** Sent when the bot could not answer at all: the customer must never be left without a reply. */
  botUnavailable: (language: CustomerLanguage = 'he'): string => {
    if (language === 'en') {
      return 'Thanks for your message! I could not process it right now, so I passed it to the studio team. They will get back to you here soon. 🙏';
    }
    return 'תודה על ההודעה! לא הצלחתי לטפל בה כרגע, אז העברתי אותה לצוות הסטודיו והם יחזרו אליך כאן בקרוב. 🙏';
  },

  /** Sent when a customer writes again while their conversation waits for staff; at most once between two staff replies. */
  waitingForStaff: (language: CustomerLanguage = 'he'): string => {
    if (language === 'en') {
      return 'Got your message and added it for the studio team. They will get back to you here soon. 🙏';
    }
    return 'קיבלתי את ההודעה והוספתי אותה לשיחה שמחכה לצוות הסטודיו. הם יחזרו אליך כאן בקרוב. 🙏';
  },

  /** Sent at once when a customer describes signs of an infected or reacting tattoo; staff take over from there. */
  medicalAdvice: (language: CustomerLanguage = 'he'): string => {
    if (language === 'en') {
      return "I'm sorry to hear that. I can't diagnose, and with fever, spreading redness, pus or pain that is getting worse, please see a doctor or an urgent care clinic today. I passed this to the studio team and they will get back to you soon.";
    }
    return 'מצטער לשמוע. אני לא יכול לאבחן, ואם יש חום, אדמומיות שמתפשטת, מוגלה או כאב שמחמיר, חשוב לפנות היום לרופא או למוקד רפואי. העברתי את השיחה לצוות הסטודיו והם יחזרו אליך בהקדם.';
  },

  /** Sent at once for work the bot never prices or books itself (a cover-up, a back, a sleeve, past 20 cm); staff take over. */
  consultationRequired: (language: CustomerLanguage = 'he'): string => {
    if (language === 'en') {
      return 'A piece like this needs a consultation with the artist first, so I cannot give a price or book it here. I passed it to the studio team and they will get back to you soon to set up a meeting.';
    }
    return 'עבודה כזאת דורשת פגישת ייעוץ עם המקעקע, אז אני לא יכול לתת עליה מחיר או לקבוע אותה כאן. העברתי את זה לצוות הסטודיו והם יחזרו אליך בקרוב לתיאום פגישה.';
  },

  /** Sent at once when a customer sends a picture while the deposit is awaited; staff verify the payment. */
  receiptReceived: (language: CustomerLanguage = 'he'): string => {
    if (language === 'en') {
      return 'Got it, thank you! The studio team will verify the payment and update you here.';
    }
    return 'קיבלתי, תודה! הצוות יאמת את התשלום ויעדכן אותך כאן.';
  },

  /** Replaces a bot reply that decided what happens to a deposit: only staff decide that. */
  depositDecisionByStaff: (language: CustomerLanguage = 'he'): string => {
    if (language === 'en') {
      return 'What happens with the deposit is decided by the studio team. I passed your message on and they will get back to you here.';
    }
    return 'ההחלטה לגבי המקדמה נקבעת על ידי צוות הסטודיו. העברתי להם את ההודעה והם יחזרו אליך כאן.';
  },

  sketchHeld: ({
    artistName,
    dateYmd,
    timeSlot,
  }: SketchTemplateParams): string => {
    const { dayName, formattedDate } = formatHebrewDateDetails(
      dateYmd,
      timeSlot,
    );
    return `מעולה! רשמתי את הבקשה שלך לפגישת סקיצה (יום ${dayName} ה-${formattedDate} בשעה ${timeSlot} אצל ${artistName}) והעברתי אותה לאישור צוות הסטודיו. המועד ייסגר רק אחרי האישור, ונחזור אליך כאן בהקדם עם עדכון ופרטים לשריון! 🙌`;
  },

  tattooHeld: ({
    artistName,
    dateYmd,
    timeSlot,
  }: TattooTemplateParams): string => {
    const { dayName, formattedDate } = formatHebrewDateDetails(
      dateYmd,
      timeSlot,
    );
    return `מעולה! רשמתי את הבקשה שלך לקעקוע (יום ${dayName} ה-${formattedDate} בשעה ${timeSlot} אצל ${artistName}) והעברתי אותה לאישור צוות הסטודיו. המועד ייסגר רק אחרי האישור, ונחזור אליך כאן בהקדם עם הצעת מחיר ופרטים לשריון! 🖤`;
  },

  waitlistJoined: (): string => {
    return `מעולה, רשמתי אותך ברשימת ההמתנה שלנו! 💫

העברתי את הבקשה לצוות הסטודיו. אם יתפנה מועד מתאים (למשל בעקבות ביטול או שינוי), הצוות יבדוק ויחזור אליך כאן.
אם יש לך שאלות או רעיון חדש בינתיים, אנחנו תמיד כאן!`;
  },

  bookingConfirmed: ({
    artistName,
    dateYmd,
    timeSlot,
  }: BookingConfirmedTemplateParams): string => {
    const { dayName, formattedDate } = formatHebrewDateDetails(
      dateYmd,
      timeSlot,
    );
    return `איזה כיף, התור שלך נקבע רשמית! 🎉

🗓 מתי: יום ${dayName} ה-${formattedDate} בשעה ${timeSlot}
🎨 מקעקע/ת: ${artistName}
📍 איפה: ${STUDIO_LOCATION_TEXT}

נשלח לך תזכורת מסודרת לפני התור. נתראה בקרוב! ✨`;
  },
};
