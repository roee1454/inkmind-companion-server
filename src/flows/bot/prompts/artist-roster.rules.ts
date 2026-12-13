import { sanitizePromptText } from '../../../platform/common/text/sanitization.js';

export interface RosterArtist {
  id: string;
  name: string;
}

/**
 * The studio's artists with their ids, for every turn. Tool results are not part of the history the model
 * reads, so an id learned from `suggest_artists` one turn is gone the next: without the roster the model
 * called `suggest_artists` again just to get an id, and re-sent the whole list after the customer had chosen.
 */
export function formatArtistRoster(artists: RosterArtist[]): string {
  if (artists.length === 0) return '';
  const lines = artists.map(
    (a) => `- ${sanitizePromptText(a.name, 60)} [staffId: ${a.id}]`,
  );
  const only = artists.length === 1 ? artists[0]! : null;
  const rule = only
    ? `יש בסטודיו אמן פעיל אחד בלבד (${sanitizePromptText(only.name, 60)}): אל תשאל את הלקוח עם מי הוא רוצה לקבוע ואל תציג אותו כבחירה. התייחס אליו כאל האמן של התור ועבור ישר לימים ושעות.`
    : 'בחירת הלקוח באמן נשארת בתוקף לאורך כל השיחה. את ה-staffId של האמן שנבחר קח מכאן, ואל תקרא שוב ל-suggest_artists רק כדי לקבל מזהה או אחרי שהלקוח כבר בחר או אישר.';
  return `\n\n<studio_artists>\n[אמני הסטודיו הפעילים והמזהים שלהם]\n${lines.join('\n')}\n${rule}\n</studio_artists>`;
}

/**
 * The staff id behind what the model passed as `staffId`: the id itself, or, when it passed the artist's
 * name by mistake, the one artist that name matches.
 */
export function resolveArtistId(
  artists: RosterArtist[],
  reference: string,
): string | null {
  const ref = reference.trim();
  if (!ref) return null;
  const byId = artists.find((a) => a.id === ref);
  if (byId) return byId.id;
  const wanted = ref.toLowerCase();
  const byName = artists.filter((a) => a.name.trim().toLowerCase() === wanted);
  if (byName.length === 1) return byName[0]!.id;
  const partial = artists.filter((a) => a.name.toLowerCase().includes(wanted));
  return partial.length === 1 ? partial[0]!.id : null;
}
