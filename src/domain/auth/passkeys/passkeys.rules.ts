/** How long a passkey ceremony may take between asking for options and answering. */
export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60_000;

/** The origins WebAuthn accepts, from the comma-separated variable. Empty entries are dropped. */
export function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

/**
 * A sign-in counter only has to grow when the authenticator keeps one. Many synced passkeys always report 0, which is
 * fine; a non-zero value that does not exceed the stored one means the credential was cloned.
 */
export function counterLooksCloned(stored: number, reported: number): boolean {
  return reported !== 0 && reported <= stored;
}
