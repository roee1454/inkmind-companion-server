import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { notificationSelectorSchema, notificationsQuerySchema } from '../../../domain/notifications/notifications.dto.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { updateStaffSchema } from '../../../domain/staff/staff.dto.js';
import { StaffService } from '../../../domain/staff/staff.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';

const selector = { ...notificationSelectorSchema.shape };

/** The member's own side of the app: their profile and hours, and the studio's notifications. */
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
        description: 'Change your own details or weekly work hours (`workHours` replaces the whole week, and bookable slots follow it).',
        // Role and active belong to the management of the team, which stays in the app even for an admin.
        input: updateStaffSchema.omit({ role: true, active: true }).shape,
        effect: 'write',
      },
      (dto) => this.staff.update(actor.id, dto, actor),
    );
    defineTool(
      server,
      actor,
      { name: 'list_notifications', description: "The studio's notifications, newest first, with a cursor for the next page.", input: notificationsQuerySchema.shape, effect: 'read' },
      (query) => this.notifications.list(query),
    );
    defineTool(
      server,
      actor,
      { name: 'mark_notifications_read', description: 'Mark notifications read. Give exactly one of `ids`, `kind` or `all`.', input: selector, effect: 'write' },
      async (s) => ({ affected: await this.notifications.markRead(notificationSelectorSchema.parse(s)) }),
    );
    defineTool(
      server,
      actor,
      { name: 'delete_notifications', description: 'Delete notifications for good. Give exactly one of `ids`, `kind` or `all`.', input: selector, effect: 'destructive' },
      async (s) => ({ affected: await this.notifications.remove(notificationSelectorSchema.parse(s)) }),
    );
  }
}
