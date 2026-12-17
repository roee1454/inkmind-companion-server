/** How long a code lives between the member's approval and the client's exchange. */
export const CODE_TTL_MS = 60_000;
/** How long an access token made through OAuth lasts. There is no refresh token: the client signs in again after this. */
export const OAUTH_TOKEN_DAYS = 90;

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Where a client may ask for codes to be sent: HTTPS anywhere, or plain HTTP on this machine (command-line clients
 * listen on a local port). Anything else could hand a code to a page or app that is not the client.
 */
export function isAllowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK.has(url.hostname);
}

/** The name an access made through OAuth gets in the app's list: who asked, and when. */
export function connectionName(clientName: string, now: Date): string {
  return `${clientName} · ${now.getDate()}.${now.getMonth() + 1}.${now.getFullYear() % 100}`;
}
