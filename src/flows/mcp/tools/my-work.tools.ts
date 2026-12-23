import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { notificationSelectorSchema, notificationsQuerySchema } from '../../../domain/notifications/notifications.dto.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { updateStaffSchema } from '../../../domain/staff/staff.dto.js';
import { StaffService } from '../../../domain/staff/staff.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';

const selector = { ...notificationSelectorSchema.shape };

/** The member's own side of the app: their profile, hours and choice of notifications, and the notifications that reach them. */
@Injectable()
export class MyWorkTools implements McpToolSet {
  constructor(
    private readonly staff: StaffService,
    private readonly notifications: NotificationsService,
  ) {}

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      { name: 'get_my_profile', description: 'The staff member you act as: id, role, work hours.', input: {}, effect: 'read' },
      () => this.staff.get(actor.id),
    );
    defineTool(
      server,
      actor,
      {
        name: 'update_my_profile',
        description:
          'Change your own details, weekly work hours (`workHours` replaces the whole week, and bookable slots follow it) or notifications: `notificationLevel` is what reaches you (`mine`, `system` or `everything`) and `notificationsEnabled` turns the alerts on your devices on and off.',
        // Role and active belong to the management of the team, which stays in the app even for an admin.
        input: updateStaffSchema.omit({ role: true, active: true }).shape,
        effect: 'write',
      },
      (dto) => this.staff.update(actor.id, dto, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'list_notifications',
        description: 'The notifications that reach you at the level you chose (`notificationLevel` in your profile), newest first, with a cursor for the next page.',
        input: notificationsQuerySchema.omit({ alerting: true }).shape,
        effect: 'read',
      },
      (query) => this.notifications.list({ ...query, alerting: false }, actor.id),
    );
    defineTool(
      server,
      actor,
      { name: 'mark_notifications_read', description: 'Mark notifications read, among the ones that reach you. Give exactly one of `ids`, `kind` or `all`.', input: selector, effect: 'write' },
      async (s) => ({ affected: await this.notifications.markRead(notificationSelectorSchema.parse(s), actor.id) }),
    );
    defineTool(
      server,
      actor,
      { name: 'delete_notifications', description: 'Delete notifications for good, among the ones that reach you. Give exactly one of `ids`, `kind` or `all`.', input: selector, effect: 'destructive' },
      async (s) => ({ affected: await this.notifications.remove(notificationSelectorSchema.parse(s), actor.id) }),
    );
  }
}
