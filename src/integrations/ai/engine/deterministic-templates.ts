import {
  healthNoticeChatText,
  locationLine,
} from '../../../modules/settings/studio-copy.js';
import { fromYmd, weekdayName } from '../../../common/time/date-utils.js';

export function formatHebrewDateDetails(
  dateYmd: string,
  timeSlot: string,
): {
  dayName: string;
  formattedDate: string;
  timeSlot: string;
} {
  const d = fromYmd(dateYmd);
  const dayName = weekdayName(d.getDay());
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
  /** Settings.locationText */
  locationText: string;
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
    return `יש לנו אמנים מעולים בסטודיו: 🖤\n\n${lines.join('\n')}\n\nעם מי מהם תרצה לקבוע ואיזה ימים נוחים לך?`;
  },

  healthDeclarationNotice: ({
    formUrl,
  }: HealthDeclarationTemplateParams): string => {
    return healthNoticeChatText(formUrl);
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
    return `מעולה! שריינתי לך את המשבצת במערכת (יום ${dayName} ה-${formattedDate} בשעה ${timeSlot} אצל ${artistName}) והעברתי את הפרטים לבדיקת צוות הסטודיו. נחזור אליך כאן בהקדם עם אישור ופרטים לשריון! 🙌`;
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
    return `מעולה! שריינתי לך את המשבצת במערכת (יום ${dayName} ה-${formattedDate} בשעה ${timeSlot} אצל ${artistName}) והעברתי את הפרטים לבדיקת צוות הסטודיו. נחזור אליך כאן בהקדם עם הצעת מחיר ופרטים לשריון! 🖤`;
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
    locationText,
  }: BookingConfirmedTemplateParams): string => {
    const { dayName, formattedDate } = formatHebrewDateDetails(
      dateYmd,
      timeSlot,
    );
    return `איזה כיף, התור שלך נקבע רשמית! 🎉

🗓 מתי: יום ${dayName} ה-${formattedDate} בשעה ${timeSlot}
🎨 מקעקע/ת: ${artistName}
${locationLine(locationText)}

נשלח לך תזכורת מסודרת לפני התור. נתראה בקרוב! ✨`;
  },
};
