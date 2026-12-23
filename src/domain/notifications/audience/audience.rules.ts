import type {
  NotificationKind,
  NotificationLevel,
  StaffRole,
} from '../../../generated/prisma/enums.js';
import { isAdminRole } from '../../../platform/common/auth/auth-user.js';

/** A staff member as the reader of notifications: who they are and what they chose to be told about (BC-110). */
export interface NotificationReader {
  id: string;
  role: StaffRole;
  level: NotificationLevel;
}

/**
 * Whether a notification reaches a reader, in the app's list and as a push. The levels nest: `mine` is what concerns
 * the reader, `system` adds every system notification, `everything` adds every customer's WhatsApp message. What
 * concerns nobody in particular concerns the owners and admins, so a new customer is never seen by no one.
 */
export function reaches(
  reader: NotificationReader,
  notification: { kind: NotificationKind; concerns: readonly string[] },
): boolean {
  if (reader.level === 'everything') return true;
  if (reader.level === 'system' && notification.kind === 'system') return true;
  return notification.concerns.length === 0
    ? isAdminRole(reader.role)
    : notification.concerns.includes(reader.id);
}

/** `reaches` as a filter on the notifications table. The two are held together by `test/notifications.e2e-spec.ts`. */
export function reachesFilter(reader: NotificationReader) {
  if (reader.level === 'everything') return {};
  const concernsReader = isAdminRole(reader.role)
    ? { OR: [{ concerns: { has: reader.id } }, { concerns: { isEmpty: true } }] }
    : { concerns: { has: reader.id } };
  return reader.level === 'system'
    ? { OR: [{ kind: 'system' as const }, concernsReader] }
    : concernsReader;
}
