/** True for Prisma's unique-constraint violation (P2002), so a race on a unique column maps to a 409. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}
