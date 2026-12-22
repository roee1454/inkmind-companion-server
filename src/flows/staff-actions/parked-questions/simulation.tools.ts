import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { isSimulatedPhone } from '../../../domain/whatsapp/simulated-phone.rules.js';
import { WhatsAppConfig } from '../../../domain/whatsapp/whatsapp-config.service.js';
import { isAdminRole } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { ParkedQuestionsService } from '../../../domain/conversations/parked-questions/parked-questions.service.js';
import { ParkedQuestionActions } from './parked-questions.service.js';

/**
 * BC-087 in a simulation: the parked questions, staff's answer to one, and the setting that turns parking on. Only
 * where the simulation is on (dev), for owners and admins; an answer goes only to a simulated (+999) customer.
 */
@Injectable()
export class ParkedQuestionSimulationTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly actions: ParkedQuestionActions,
    private readonly settings: SettingsService,
    private readonly parked: ParkedQuestionsService,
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
        name: 'simulate_question_parking',
        description: 'Turn on or off the bot parking questions it cannot answer for staff while it keeps booking (BC-087). Returns the setting as it is now.',
        input: { on: z.boolean() },
        effect: 'write',
        simulation: true,
      },
      async ({ on }) => ({ parkUnknownQuestions: (await this.settings.update({ parkUnknownQuestions: on })).parkUnknownQuestions }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'simulate_parked_questions',
        description: 'The questions the bot parked for staff (open by default, or all), with their state, topic, the customer\'s words and how many times they were asked.',
        input: { state: z.enum(['open', 'all']).default('open') },
        effect: 'read',
      },
      ({ state }) => this.actions.list({ state }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'simulate_answer_parked_question',
        description: 'Answer a parked question as staff do in the app: the text goes to the simulated customer and the bot keeps the conversation. `saveAsFaq` adds it to the FAQ.',
        input: { id: z.string().min(1), text: z.string().trim().min(1).max(2000), saveAsFaq: z.object({ question: z.string().trim().min(1).max(300) }).optional() },
        effect: 'write',
        simulation: true,
      },
      async ({ id, text, saveAsFaq }) => {
        const q = await this.parked.find(id);
        if (!q) throw domainError('parked_question_not_found');
        if (!isSimulatedPhone(q.customer.phone ?? '')) throw domainError('invalid_phone', 'רק שאלה של לקוח סימולציה (+999).');
        return this.actions.answer(id, actor, { text, ...(saveAsFaq ? { saveAsFaq } : {}) });
      },
    );
  }
}
