import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { messagesQuerySchema } from '../../../domain/conversations/conversations.dto.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import {
  defineTool,
  type McpToolSet,
} from '../../../platform/mcp/registration.tools.js';

/** The WhatsApp inbox, read only. Sending is a separate, approved step. */
@Injectable()
export class ConversationsTools implements McpToolSet {
  constructor(private readonly conversations: ConversationsService) {}

  register(server: McpServer): void {
    defineTool(
      server,
      {
        name: 'list_conversations',
        description: 'The inbox: every conversation, newest message first.',
        input: {},
        effect: 'read',
      },
      () => this.conversations.list(),
    );
    defineTool(
      server,
      {
        name: 'get_conversation_messages',
        description:
          'The newest messages of a conversation, oldest first. Page back with `before` (a message id).',
        input: { id: z.string().min(1), ...messagesQuerySchema.shape },
        effect: 'read',
      },
      ({ id, ...query }) => this.conversations.messages(id, query),
    );
  }
}
