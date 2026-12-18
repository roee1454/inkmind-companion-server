/** Where the studio is, as the staff actions' customer texts say it. */
export const STUDIO_LOCATION_TEXT =
  'שוהם מרקט קומה מינוס אחת, יש חנייה בשפע במתחם INKMIND!';

/**
 * A template parameter as Meta accepts it: no new lines or tabs and no more than four spaces in a row (error 132018),
 * so a customer name or a note with a line break does not fail the whole template (BC-078).
 */
export function templateParam(text: string): string {
  return text.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim();
}
