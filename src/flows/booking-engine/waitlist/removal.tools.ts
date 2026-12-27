import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { WaitlistRemoval } from './removal.service.js';

/** BC-151 for an assistant connected as staff: what the "remove from the list" button of the app does. */
@Injectable()
export class WaitlistRemovalTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly removal: WaitlistRemoval,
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
        name: 'remove_from_waitlist',
        description:
          'Takes an entry off the waitlist (its id from list_waitlist). The customer is told nothing, and staff cannot put the entry back. A slot the entry was offered passes to the next in line, who is offered it on WhatsApp.',
        input: { entryId: z.string().min(1) },
        effect: 'destructive',
      },
      async ({ entryId }) => {
        await this.removal.byStaff(entryId, actor.id);
        return { done: true };
      },
    );
  }
}
