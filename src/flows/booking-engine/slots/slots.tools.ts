import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { addDays, fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { SlotService } from './slot.service.js';

/** When an artist is free, as the bot sees it. */
@Injectable()
export class SlotTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly slots: SlotService,
    private readonly registry: McpToolRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.add(this);
  }

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      {
        name: 'find_free_slots',
        description:
          "The free starts of an artist (UTC instants), by the same check the bot uses: work hours, appointments, time blocks, closures, the artist's Google Calendar, and times kept for other customers. From tomorrow until the studio's booking horizon.",
        input: {
          staffId: z.string().min(1),
          from: z.iso.date().describe('First day, YYYY-MM-DD in the studio timezone.'),
          days: z.number().int().min(1).max(14).default(7),
          durationMinutes: z.number().int().min(15).max(1440).describe('How long the appointment is: the length on the estimate of the job, two hours for a consultation.'),
          requestId: z.string().optional().describe('The request of an approval card: the time kept for it counts as free.'),
        },
        effect: 'read',
      },
      async ({ from, days, ...input }) => {
        const dates = Array.from({ length: days }, (_, i) => toYmd(addDays(fromYmd(from), i)));
        return { starts: (await this.slots.freeOnDays({ ...input, dates })).map((d) => d.toISOString()) };
      },
    );
  }
}
