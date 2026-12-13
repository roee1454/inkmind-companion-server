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

  staffEscalated: (): string => {
    return 'העברתי את השיחה לבדיקת צוות הסטודיו. אחד המקעקעים או מנהל הסטודיו יחזור אליך כאן בהקדם האפשרי! 🙏';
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

ברגע שיתפנה מועד מתאים (למשל בעקבות ביטול או שינוי), נשלח לך כאן הודעה ראשונים כדי לתפוס אותו.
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
