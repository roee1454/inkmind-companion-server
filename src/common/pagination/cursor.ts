/** Opaque keyset cursor for lists ordered by a timestamp, newest first, with the id as tie-break. */
export function encodeCursor(at: Date, id: string): string {
  return Buffer.from(JSON.stringify({ u: at.toISOString(), i: id })).toString(
    'base64url',
  );
}

export function decodeCursor(
  cursor: string,
): { updatedAt: Date; id: string } | null {
  try {
    const { u, i } = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    ) as { u?: unknown; i?: unknown };
    const updatedAt = typeof u === 'string' ? new Date(u) : null;
    return updatedAt &&
      !Number.isNaN(updatedAt.getTime()) &&
      typeof i === 'string'
      ? { updatedAt, id: i }
      : null;
  } catch {
    return null;
  }
}
