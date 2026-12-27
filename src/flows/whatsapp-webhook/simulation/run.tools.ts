import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { startRunSchema } from '../../../domain/costs/simulation-runs/simulation-runs.rules.js';
import { SimulationRuns } from '../../../domain/costs/simulation-runs/simulation-runs.service.js';
import { WhatsAppConfig } from '../../../domain/whatsapp/whatsapp-config.service.js';
import { isAdminRole } from '../../../platform/common/auth/auth-user.js';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';

/** BC-091: the budget and the stop of a round of live tests. Only where the simulation is on, for owners and admins. */
@Injectable()
export class SimulationRunTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly runs: SimulationRuns,
    private readonly whatsapp: WhatsAppConfig,
    private readonly registry: McpToolRegistry,
  ) {}

  onModuleInit(): void {
    if (this.whatsapp.simulationEnabled()) this.registry.add(this);
  }

  register(server: McpServer, actor: McpActor): void {
    if (!isAdminRole(actor.role)) return;
    defineTool(
      server,
      actor,
      {
        name: 'start_simulation_run',
        description:
          "Open a round of live tests with a hard budget. The bot answers simulated (+999) customers only while a run is open, and stops by itself when the budget is used up. This spends the studio's real money: call it only when the owner asked for this round, and never to go on after a run was stopped or used up its budget. The budget covers the bot's model calls on this server, not what you cost yourself.",
        input: startRunSchema.shape,
        // Marked so that clients ask the person first: it lets money be spent.
        effect: 'destructive',
        simulation: true,
      },
      ({ budgetUsd }) => this.runs.start(budgetUsd, actor.id),
    );
    defineTool(
      server,
      actor,
      {
        name: 'stop_simulation_run',
        description: 'Stop the open round of live tests at once: no further model call is made for simulated customers and the bot sends them nothing more. Real customers are not affected.',
        input: {},
        effect: 'write',
        simulation: true,
      },
      async () => ({ run: await this.runs.stop() }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'get_simulation_run',
        description: 'The latest round of live tests: open, stopped or spent, its budget and what it has cost so far.',
        input: {},
        effect: 'read',
      },
      async () => ({ run: await this.runs.latest() }),
    );
  }
}
