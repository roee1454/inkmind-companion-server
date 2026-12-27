import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { artistEstimateSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { BotCardsService } from '../staff/cards.service.js';
import { estimateInput } from '../staff/cards.tools.js';
import { ProjectEstimate } from './estimate.service.js';

/** BC-193 for an assistant connected as staff: the "send an estimate" button of a project. */
@Injectable()
export class ProjectEstimateTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly estimates: ProjectEstimate,
    private readonly cards: BotCardsService,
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
        name: 'send_project_estimate',
        description:
          'Price the tattoo of a project that has no session yet, usually after its consultation. The customer is told the estimate at once and the bot finds a time with them, in the same project; what they already paid counts in the deposit. When an `estimate` card waits for this customer, answer it with give_estimate instead. The price, the length and the deposit are the artist\'s: ask when you do not know them.',
        input: { projectId: z.string().min(1), ...estimateInput },
        effect: 'customer',
      },
      async ({ projectId, ...estimate }) => ({ done: true, ...(await this.cards.recent(await this.estimates.send(projectId, artistEstimateSchema.parse(estimate), actor))) }),
    );
  }
}
