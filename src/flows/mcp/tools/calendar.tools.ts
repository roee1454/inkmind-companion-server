import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClosuresService } from '../../../domain/closures/closures.service.js';
import { createTimeBlockSchema, timeBlocksQuerySchema } from '../../../domain/time-blocks/time-blocks.dto.js';
import { TimeBlocksService } from '../../../domain/time-blocks/time-blocks.service.js';
import { WaitlistService } from '../../../domain/waitlist/waitlist.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';

/** What takes time away from the calendar (blocks, closed days, holidays) and who waits for it. */
@Injectable()
export class CalendarTools implements McpToolSet {
  constructor(
    private readonly timeBlocks: TimeBlocksService,
    private readonly closures: ClosuresService,
    private readonly waitlist: WaitlistService,
  ) {}

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      {
        name: 'list_time_blocks',
        description: 'Time blocked off for an artist (reserve duty, vacation, a meeting), soonest first. Filter by artist and by overlap with a range.',
        input: timeBlocksQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.timeBlocks.list(query),
    );
    defineTool(
      server,
      actor,
      {
        name: 'create_time_block',
        description:
          "Block an artist's time (reserve duty, vacation, a meeting): its slots stop being offered. Appointments already there are not moved; `conflictingAppointments` in the answer counts them.",
        input: createTimeBlockSchema.shape,
        effect: 'write',
      },
      // The rule across two fields (end after start) is not in `shape`.
      async (dto) => this.timeBlocks.create(createTimeBlockSchema.parse(dto), actor),
    );
    defineTool(
      server,
      actor,
      { name: 'delete_time_block', description: 'Remove a block; its slots are offered again.', input: { id: z.string().min(1) }, effect: 'destructive' },
      async ({ id }) => {
        await this.timeBlocks.remove(id, actor);
        return { ok: true };
      },
    );
    defineTool(
      server,
      actor,
      { name: 'list_closures', description: 'Days the whole studio is closed.', input: {}, effect: 'read' },
      () => this.closures.list(),
    );
    defineTool(
      server,
      actor,
      {
        name: 'list_holidays',
        description: 'The coming holidays and whether the studio closes for each.',
        input: { includeMinor: z.boolean().default(false).describe('Also minor holidays and fasts.') },
        effect: 'read',
      },
      ({ includeMinor }) => this.closures.holidays(includeMinor),
    );
    defineTool(
      server,
      actor,
      { name: 'list_waitlist', description: 'Customers waiting for a slot to open or offered one, in line order.', input: {}, effect: 'read' },
      () => this.waitlist.forStaff(),
    );
  }
}
