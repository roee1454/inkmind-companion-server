/**
 * Who a request counts against in the rate limit. A signed-in staff member is counted by their own id:
 * behind the proxy every device of the studio can share one address, and counting by address let one
 * phone's burst of reloads lock the whole team out. Anyone else is counted by address. The token is
 * verified, not just decoded, so a made-up `sub` cannot buy a fresh allowance.
 */
export function throttleTracker(
  request: { headers: Record<string, unknown>; ip?: string },
  verify: (token: string) => { sub?: unknown },
): string {
  const header = request.headers.authorization;
  const [scheme, token] = typeof header === 'string' ? header.split(' ') : [];
  if (scheme === 'Bearer' && token) {
    try {
      const { sub } = verify(token);
      if (typeof sub === 'string' && sub) return `staff:${sub}`;
    } catch {
      // An invalid or expired token: counted by address, and the auth guard answers 401.
    }
  }
  return `ip:${request.ip ?? 'unknown'}`;
}
