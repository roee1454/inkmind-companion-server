/** A web client says so with this header; it is also what keeps the refresh cookie out of cross-site requests. */
export const WEB_CLIENT_HEADER = 'x-client';
export const REFRESH_COOKIE = 'inkmind_rt';
/** The cookie is only sent to the auth routes. */
export const REFRESH_COOKIE_PATH = '/v1/auth';

export const isWebClient = (header: string | undefined): boolean =>
  header?.trim().toLowerCase() === 'web';

/** The refresh token out of a `Cookie` header, or undefined. */
export function readRefreshCookie(cookieHeader: string | undefined) {
  for (const part of cookieHeader?.split(';') ?? []) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === REFRESH_COOKIE) {
      const value = part.slice(eq + 1).trim();
      return value ? decodeURIComponent(value) : undefined;
    }
  }
  return undefined;
}

/** `Secure` is off for a plain-http origin (local development), where browsers would not keep the cookie. */
export function refreshCookieOptions(webOrigin: string | undefined) {
  return {
    httpOnly: true,
    secure: webOrigin?.startsWith('https:') ?? false,
    sameSite: 'strict' as const,
    path: REFRESH_COOKIE_PATH,
  };
}
