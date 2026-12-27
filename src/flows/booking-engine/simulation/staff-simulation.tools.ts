import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { workWindowSchema } from '../../../domain/staff/staff.dto.js';
import { WhatsAppConfig } from '../../../domain/whatsapp/whatsapp-config.service.js';
import { isAdminRole } from '../../../platform/common/auth/auth-user.js';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { CARD_KINDS, cardActionSchema } from '../staff/cards.rules.js';
import { StaffSimulation } from './staff-simulation.service.js';

const phone = z.string().min(1).describe('A +999 number (6 to 10 digits after 999): the simulated customer.');

/**
 * The staff side of a simulated booking with the new engine: the decision cards (estimate, approval, deposit proof,
 * health form), a filed health form, and artists to book with. Only where the simulation is on, for owners and admins.
 */
@Injectable()
export class StaffSimulationTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly simulation: StaffSimulation,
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
        name: 'simulate_staff_cards',
        description:
          "The open staff decision cards of the new bot engine (estimate, approval, proof, health_form), optionally only a simulated customer's. Each card has kind, entityId and the actions staff can take.",
        input: { phone: phone.optional() },
        effect: 'read',
      },
      ({ phone: number }) => this.simulation.cards(number),
    );
    defineTool(
      server,
      actor,
      {
        name: 'simulate_staff_card_action',
        description:
          'Do what a staff member does on a decision card in the app: estimate {action:"estimate", estimate:{priceMin, priceMax, durationMinutes, deposit, sessions}}, needs_consultation, decline, approve, propose_slot {start}, reject {reason, text?}, verify (deposit proof or health form), unrelated, will_talk. Returns the customer\'s conversation after the bot answered.',
        input: { kind: z.enum(CARD_KINDS), entityId: z.string().min(1), decision: cardActionSchema },
        effect: 'write',
        simulation: true,
      },
      ({ kind, entityId, decision }) => this.simulation.act(kind, entityId, decision, actor),
    );
    defineTool(
      server,
      actor,
      {
        name: 'simulate_health_form_filed',
        description:
          "File the health declaration of a simulated customer, as if they filled the studio's form from the link: `flagged` true means an answer that needs staff review. Returns the conversation after the bot answered.",
        input: { phone, flagged: z.boolean().default(false) },
        effect: 'write',
        simulation: true,
      },
      ({ phone: number, flagged }) => this.simulation.fileHealthForm(number, flagged),
    );
    defineTool(
      server,
      actor,
      {
        name: 'simulate_add_artist',
        description:
          'Add an artist to the studio for simulations (an invited staff member with work hours and a portfolio link). Work hours: [{dayOfWeek 0-6 (0 = Sunday), startTime "HH:MM", endTime "HH:MM"}].',
        input: {
          name: z.string().trim().min(2),
          workHours: z.array(workWindowSchema).min(1),
          portfolioUrl: z.url().optional(),
        },
        effect: 'write',
        simulation: true,
      },
      (args) => this.simulation.addArtist(args, actor),
    );
  }
}
