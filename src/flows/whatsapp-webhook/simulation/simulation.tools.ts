import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { WhatsAppConfig } from '../../../domain/whatsapp/whatsapp-config.service.js';
import {
  isAdminRole,
} from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import {
  defineTool,
  type McpActor,
  type McpToolSet,
} from '../../../platform/mcp/registration.tools.js';
import { simulatedMessageSchema } from './simulation.dto.js';
import { SimulationService } from './simulation.service.js';

const phone = z
  .string()
  .min(1)
  .describe(
    'A +999 number (6 to 10 digits after 999): the simulated customer.',
  );

/**
 * `/v1/simulation` as MCP tools, so a development client can talk to the real bot without reaching the server over
 * HTTP. They exist only where the simulation is on (`SIMULATION_TOKEN` set) and only for owners and admins.
 */
@Injectable()
export class SimulationTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly simulation: SimulationService,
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
        name: 'simulate_customer_message',
        description:
          "Send a WhatsApp message as a simulated customer, through the same path as Meta's webhook, and wait for the bot's answer. A new +999 number is a new customer; the same number continues its conversation. Returns the bot's replies and the conversation's status and who controls it (bot, staff, paused, blocked); `timedOut` means the bot was still working (read the rest with get_simulated_conversation).",
        input: {
          ...simulatedMessageSchema.shape,
          phone,
          waitSeconds: z
            .number()
            .int()
            .min(0)
            .max(240)
            .default(50)
            .describe("Seconds to wait for the bot's answer."),
        },
        effect: 'write',
        simulation: true,
      },
      (args) => {
        if (!args.image && !args.text.trim())
          throw domainError('validation_failed', 'צריך טקסט או תמונה.');
        return this.simulation.send(args);
      },
    );
    defineTool(
      server,
      actor,
      {
        name: 'get_simulated_conversation',
        description:
          'The whole conversation of a simulated customer (every message, status and control) and the appointments the bot made.',
        input: { phone },
        effect: 'read',
      },
      ({ phone: number }) => this.simulation.transcript(number),
    );
  }
}
