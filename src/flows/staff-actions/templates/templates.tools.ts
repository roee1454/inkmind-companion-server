import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { isAdminRole } from '../../../platform/common/auth/auth-user.js';
import { submitWordingSchema, useWordingSchema } from '../../../domain/whatsapp/templates/wordings.dto.js';
import { TemplateWordings } from '../../../domain/whatsapp/templates/wordings.service.js';
import { sendTemplateSchema, startWithTemplateSchema } from '../conversation/actions.dto.js';
import { TemplateActionsService } from './template-actions.service.js';

/**
 * Approved WhatsApp templates: the way to write to a customer outside the 24-hour window. And their wordings: the
 * studio's own text for a template, sent to Meta for approval (BC-101).
 */
@Injectable()
export class TemplateTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly templates: TemplateActionsService,
    private readonly wordings: TemplateWordings,
    private readonly registry: McpToolRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.add(this);
  }

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      { name: 'list_templates', description: "The studio's approved WhatsApp templates with their text, language and parameters.", input: {}, effect: 'read' },
      () => this.templates.listTemplates(),
    );
    defineTool(
      server,
      actor,
      {
        name: 'send_template',
        description: 'Send an approved template to a conversation, with its parameters in order. For a customer whose 24-hour window is closed.',
        input: { conversationId: z.string().min(1), ...sendTemplateSchema.shape },
        effect: 'customer',
      },
      ({ conversationId, ...dto }) => this.templates.sendTemplate(conversationId, actor, dto),
    );
    defineTool(
      server,
      actor,
      {
        name: 'start_conversation',
        description: 'Write first to a customer through an approved template: an existing customer (`customerId`) or a phone number (a customer is created when there is none). `initialStatus` says who answers them next, the bot or staff.',
        input: startWithTemplateSchema.shape,
        effect: 'customer',
      },
      (dto) => this.templates.startWithTemplate(actor, dto),
    );
    defineTool(
      server,
      actor,
      {
        name: 'list_template_wordings',
        description:
          "Every template the studio sends, with its original text on Meta, the variables a wording may use, and the studio's own wordings of it per language: waiting for Meta, approved, refused (with the reason), and which one customers get now.",
        input: {},
        effect: 'read',
      },
      () => this.wordings.list(),
    );
    // Changing what every customer reads is the studio's management: an owner's or an admin's assistant only, as in the app.
    if (!isAdminRole(actor.role)) return;
    defineTool(
      server,
      actor,
      {
        name: 'submit_template_wording',
        description:
          "Send a new wording of a template to Meta for approval. `body` is the full text with the template's variables as `{key}` (keys from list_template_wordings). It must read as a service message about the customer's own booking: no offers, no invitation to book. Customers keep getting the current wording until Meta approves this one, then it replaces it. One wording per template and language waits at a time.",
        input: submitWordingSchema.shape,
        effect: 'write',
      },
      (dto) => this.wordings.submit(actor, dto),
    );
    defineTool(
      server,
      actor,
      {
        name: 'use_template_wording',
        description: 'Choose what customers get for a template and language: an approved wording by its id, or the original (`wordingId` null).',
        input: useWordingSchema.shape,
        effect: 'write',
      },
      async (dto) => {
        await this.wordings.use(dto);
        return { ok: true };
      },
    );
    defineTool(
      server,
      actor,
      {
        name: 'withdraw_template_wording',
        description: 'Delete a wording, here and on Meta: one that waits is taken back, one in use gives its place to the original.',
        input: { wordingId: z.string().min(1) },
        effect: 'destructive',
      },
      async ({ wordingId }) => {
        await this.wordings.withdraw(wordingId);
        return { ok: true };
      },
    );
  }
}
