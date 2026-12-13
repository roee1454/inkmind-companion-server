import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ClosuresService } from '../../../domain/closures/closures.service.js';
import { StudioSettingsService } from '../../../domain/settings/studio/studio-settings.service.js';
import { StaffService } from '../../../domain/staff/staff.service.js';
import { timeBlocksQuerySchema } from '../../../domain/time-blocks/time-blocks.dto.js';
import { TimeBlocksService } from '../../../domain/time-blocks/time-blocks.service.js';
import {
  defineTool,
  type McpToolSet,
} from '../../../platform/mcp/registration.tools.js';

/** The studio itself: who works there and when, what is closed, the studio settings. */
@Injectable()
export class StudioTools implements McpToolSet {
  constructor(
    private readonly staff: StaffService,
    private readonly timeBlocks: TimeBlocksService,
    private readonly closures: ClosuresService,
    private readonly studio: StudioSettingsService,
  ) {}

  register(server: McpServer): void {
    defineTool(
      server,
      {
        name: 'list_staff',
        description:
          'Every staff member with role and weekly work hours (the hours bookable slots come from).',
        input: {},
        effect: 'read',
      },
      () => this.staff.list(),
    );
    defineTool(
      server,
      {
        name: 'get_staff_member',
        description: 'One staff member by id.',
        input: { id: z.string().min(1) },
        effect: 'read',
      },
      ({ id }) => this.staff.get(id),
    );
    defineTool(
      server,
      {
        name: 'list_time_blocks',
        description:
          'Time blocked off for an artist (reserve duty, vacation, a meeting), soonest first. Filter by artist and by overlap with a range.',
        input: timeBlocksQuerySchema.shape,
        effect: 'read',
      },
      (query) => this.timeBlocks.list(query),
    );
    defineTool(
      server,
      {
        name: 'list_closures',
        description: 'Days the whole studio is closed.',
        input: {},
        effect: 'read',
      },
      () => this.closures.list(),
    );
    defineTool(
      server,
      {
        name: 'get_studio_settings',
        description: 'The studio settings (name, timezone, policies).',
        input: {},
        effect: 'read',
      },
      () => this.studio.get(),
    );
  }
}
