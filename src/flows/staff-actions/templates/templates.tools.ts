import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { sendTemplateSchema, startWithTemplateSchema } from '../conversation/actions.dto.js';
import { TemplateActionsService } from './template-actions.service.js';

/** Approved WhatsApp templates: the way to write to a customer outside the 24-hour window. */
@Injectable()
export class TemplateTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly templates: TemplateActionsService,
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
  }
}
