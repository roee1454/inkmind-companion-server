import { z } from 'zod';
import { parseWorkHours } from '../../../domain/staff/staff.rules.js';
import { DETERMINISTIC_TEMPLATES } from '../../../integrations/ai/engine/deterministic-templates.js';
import { sendDeterministicMessage } from './deterministic-send.js';
import type { ToolFactoryContext } from './tool-context.js';

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

interface BotArtistMatch {
  staffId: string;
  name: string;
  portfolioUrl: string | null;
  bio: string | null;
  isAdmin: boolean;
  workingHours: { day: string; startTime: string; endTime: string }[];
}

/** The studio's active artists, with their working hours in Hebrew day names. */
async function suggestArtists(
  ctx: ToolFactoryContext,
  artistName?: string,
): Promise<BotArtistMatch[]> {
  const list = await ctx.services.prisma.staff.findMany({
    where: { active: true },
    orderBy: { name: 'asc' },
  });
  const valid = list.filter((s) => s.name.trim().length > 0);
  const toMatch = (s: (typeof valid)[number]): BotArtistMatch => ({
    staffId: s.id,
    name: s.name.trim(),
    portfolioUrl: s.portfolioUrl || null,
    bio: s.bio || null,
    isAdmin: s.role === 'owner' || s.role === 'admin',
    workingHours: parseWorkHours(s.workHours).map((w) => ({
      day: DAY_NAMES[w.dayOfWeek] ?? String(w.dayOfWeek),
      startTime: w.startTime,
      endTime: w.endTime,
    })),
  });
  if (artistName?.trim()) {
    const wanted = artistName.trim().toLowerCase();
    const matches = valid
      .filter((s) => s.name.toLowerCase().includes(wanted))
      .map(toMatch);
    if (matches.length > 0) return matches;
  }
  return valid.map(toMatch);
}

export function buildArtistTools(ctx: ToolFactoryContext) {
  const { botTool } = ctx;
  return {
    suggest_artists: botTool(
      'מחזיר ושולח את כל אמני הסטודיו הפעילים עם תיקי העבודות שלהם. יש לקרוא לכלי זה אך ורק כשמציגים את אמני הסטודיו ללקוח שטרם בחר אמן. אין לקרוא לכלי זה כאשר הלקוח כבר ציין או בחר אמן (למשל: "אני רוצה עם דור", "בא לי את דור") — במקרה כזה המשך ישירות ובטבעיות בבירור מועדים מול שעות הפעילות שלו.',
      z.object({
        artistName: z
          .string()
          .optional()
          .describe(
            'העבר רק אם הלקוח מבקש במפורש מידע או תיק עבודות של אמן ספציפי',
          ),
      }),
      async ({ artistName }) => {
        if (!artistName) {
          const allArtists = await suggestArtists(ctx);
          const templateText = DETERMINISTIC_TEMPLATES.artistsList({
            artists: allArtists.map((a) => ({
              name: a.name,
              portfolioUrl: a.portfolioUrl,
            })),
          });
          const { sent } = await sendDeterministicMessage(ctx, templateText);
          return {
            status: 'success',
            message: sent
              ? 'הודעת אמני הסטודיו נשלחה ללקוח בוואטסאפ. אל תחזור על שמותיהם או קישוריהם בטקסט חופשי.'
              : 'הצג ללקוח את אמני הסטודיו בהודעה מרוכזת: לכל אמן הצג רק את שמו ואת הקישור לתיק העבודות.',
            data: allArtists,
          };
        }
        const matches = await suggestArtists(ctx, artistName);
        const isExactMatch =
          matches.length > 0 &&
          matches.every((m) =>
            m.name.toLowerCase().includes(artistName.toLowerCase()),
          );
        if (!isExactMatch) {
          return {
            status: 'fallback_all_artists',
            message:
              'לא נמצא אמן בשם זה. הנה כל אמני הסטודיו ושעות הפעילות שלהם — ענה ללקוח בטבעיות.',
            data: matches,
          };
        }
        return {
          status: 'success',
          message:
            'הנה פרטי האמן ושעות הפעילות שלו (workingHours). ענה ללקוח בחום ובטבעיות עם ימי ושעות הפעילות שלו (לעולם אל תשתמש בדיווח רובוטי כמו "האמן נבחר"), ושאל מתי נוח לו לתאם או בדוק זמינות ביומן.',
          data: matches,
        };
      },
    ),
  };
}
