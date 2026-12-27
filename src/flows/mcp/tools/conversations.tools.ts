import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { botLevelOverrideSchema, conversationLanguageSchema } from '../../../domain/conversations/control/control.dto.js';
import { ConversationControlService } from '../../../domain/conversations/control/control.service.js';
import { messagesQuerySchema } from '../../../domain/conversations/conversations.dto.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { conversationMarksSchema } from '../../../domain/conversations/marks/marks.dto.js';
import { ConversationMarksService } from '../../../domain/conversations/marks/marks.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { ProjectReadService } from '../../../domain/projects/project-read.service.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { pictures } from '../../../platform/mcp/tool-pictures.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';

const conversationId = z.string().min(1).describe('The conversation (list_conversations).');

/** The WhatsApp inbox: reading it, and how the bot behaves in one conversation. Writing to customers is in staff-actions. */
@Injectable()
export class ConversationsTools implements McpToolSet {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly control: ConversationControlService,
    private readonly marks: ConversationMarksService,
    private readonly messages: MessagesService,
    private readonly projects: ProjectReadService,
    private readonly storage: ObjectStorage,
  ) {}

  register(server: McpServer, actor: McpActor): void {
    defineTool(
      server,
      actor,
      { name: 'list_conversations', description: 'The inbox: every conversation, newest message first.', input: {}, effect: 'read' },
      () => this.conversations.list(),
    );
    defineTool(
      server,
      actor,
      {
        name: 'get_conversation_messages',
        description: 'The newest messages of a conversation, oldest first. Page back with `before` (a message id).',
        input: { id: z.string().min(1), ...messagesQuerySchema.shape },
        effect: 'read',
      },
      ({ id, ...query }) => this.conversations.messages(id, query),
    );
    defineTool(
      server,
      actor,
      { name: 'view_message_file', description: 'The file of a message: a picture as an image, anything else as a time-limited link.', input: { messageId: z.string().min(1) }, effect: 'read' },
      async ({ messageId }) => {
        const key = await this.messages.mediaKeyOf(messageId);
        if (!key) throw domainError('media_not_found');
        return pictures(this.storage, [key]);
      },
    );
    defineTool(
      server,
      actor,
      { name: 'get_conversation_project', description: 'The project this conversation is about now, or null.', input: { conversationId }, effect: 'read' },
      ({ conversationId: id }) => this.projects.activeForConversation(id, actor),
    );
    defineTool(
      server,
      actor,
      { name: 'mark_conversation_seen', description: 'Mark a conversation read for the whole team, so its unseen count clears.', input: { conversationId }, effect: 'write' },
      ({ conversationId: id }) => this.conversations.markSeen(id),
    );
    defineTool(
      server,
      actor,
      {
        name: 'mark_conversation',
        description:
          'Keep a conversation the way staff do in the inbox: `unread` and `archived` are for the whole team, `pinned` (up to 3) and `muted` for you. An archived conversation comes back when the customer or staff write.',
        input: { conversationId, ...conversationMarksSchema.shape },
        effect: 'write',
      },
      ({ conversationId: id, ...marks }) => this.marks.set(id, actor.id, marks),
    );
    defineTool(
      server,
      actor,
      {
        name: 'set_conversation_bot_level',
        description: "The bot's level in this conversation: `off`, `supervised` (its replies wait as drafts for staff) or `free`. null follows the studio.",
        input: { conversationId, ...botLevelOverrideSchema.shape },
        effect: 'write',
      },
      async ({ conversationId: id, level }) => ({ level: await this.control.setBotLevel(id, level) }),
    );
    defineTool(
      server,
      actor,
      {
        name: 'set_conversation_language',
        description: 'The language the bot writes to this customer in. A later message of theirs in the other language changes it again.',
        input: { conversationId, ...conversationLanguageSchema.shape },
        effect: 'write',
      },
      async ({ conversationId: id, language }) => ({ language: await this.control.setLanguage(id, language) }),
    );
  }
}
