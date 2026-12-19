/** A member who may sign in: active, and past the invite (a pending invite is accepted through its link). */
export function canSignIn(staff: {
  active: boolean;
  inviteTokenHash: string | null;
  inviteAcceptedAt: Date | null;
}): boolean {
  const invitePending =
    staff.inviteTokenHash !== null && staff.inviteAcceptedAt === null;
  return staff.active && !invitePending;
}
