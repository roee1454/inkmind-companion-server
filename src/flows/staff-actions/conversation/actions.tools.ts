import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { McpToolRegistry } from '../../../platform/mcp/mcp-tool-registry.service.js';
import { defineTool, type McpActor, type McpToolSet } from '../../../platform/mcp/registration.tools.js';
import { pauseBotSchema, reactionSchema, resumeBotSchema, sendMessageSchema, setMediaCategorySchema } from './actions.dto.js';
import { ConversationActionsService } from './actions.service.js';
import { sendBotDraftSchema } from './draft.dto.js';
import { BotDraftService } from './draft.service.js';
import { MediaCategoryService } from './media-category.service.js';
import { ReactionService } from './reaction.service.js';

const conversationId = z.string().min(1).describe('The conversation (list_conversations).');
const done = { ok: true };

/** What staff do inside a conversation: write, take it from the bot or give it back, and decide on the bot's draft. */
@Injectable()
export class ConversationActionTools implements McpToolSet, OnModuleInit {
  constructor(
    private readonly actions: ConversationActionsService,
    private readonly drafts: BotDraftService,
    private readonly media: MediaCategoryService,
    private readonly reactions: ReactionService,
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
        name: 'send_message',
        description:
          "Send the customer a WhatsApp text as staff, exactly as written, in the customer's language. It takes the conversation from the bot: call give_back_to_bot when you are done. `whatsapp_window_closed` means 24 hours passed since their last message: use send_template. Pass a `clientId` (a UUID) so a retry does not send twice.",
        input: { conversationId, ...sendMessageSchema.shape },
        effect: 'customer',
      },
      ({ conversationId: id, ...dto }) => this.actions.sendMessage(id, actor, dto),
    );
    defineTool(
      server,
      actor,
      { name: 'take_over_conversation', description: 'Silence the bot in this conversation without writing to the customer. Staff answer from now on.', input: { conversationId }, effect: 'write' },
      async ({ conversationId: id }) => {
        await this.actions.takeOver(id);
        return done;
      },
    );
    defineTool(
      server,
      actor,
      {
        name: 'give_back_to_bot',
        description: 'Hand the conversation back to the bot. With `triggerTurn` (default) it answers right away what the customer left unanswered, or asks its open question again; that needs the 24-hour window open.',
        input: { conversationId, ...resumeBotSchema.shape },
        effect: 'customer',
      },
      async ({ conversationId: id, ...dto }) => {
        await this.actions.resumeBot(id, actor, dto);
        return done;
      },
    );
    defineTool(
      server,
      actor,
      { name: 'pause_bot', description: 'Keep the bot silent in this conversation until a time; it then answers what the customer left unanswered.', input: { conversationId, ...pauseBotSchema.shape }, effect: 'write' },
      async ({ conversationId: id, ...dto }) => {
        await this.actions.pause(id, actor, dto);
        return done;
      },
    );
    defineTool(
      server,
      actor,
      { name: 'stop_bot_turn', description: 'Stop the reply the bot is about to write, leaving the conversation as it is.', input: { conversationId }, effect: 'write' },
      async ({ conversationId: id }) => {
        await this.actions.cancelBotTurn(id);
        return done;
      },
    );
    defineTool(
      server,
      actor,
      { name: 'block_customer', description: 'Block the customer: their messages are kept but never answered, and staff are not told about them.', input: { conversationId }, effect: 'destructive' },
      async ({ conversationId: id }) => {
        await this.actions.block(id, actor);
        return done;
      },
    );
    defineTool(
      server,
      actor,
      { name: 'unblock_customer', description: 'Unblock the customer: the bot answers their next message.', input: { conversationId }, effect: 'write' },
      async ({ conversationId: id }) => {
        await this.actions.unblock(id, actor);
        return done;
      },
    );
    defineTool(
      server,
      actor,
      {
        name: 'tag_message_file',
        description: "Tag a customer's file as `inspiration` or as a payment receipt (`verification`), or clear the tag with null.",
        input: { messageId: z.string().min(1), ...setMediaCategorySchema.shape },
        effect: 'write',
      },
      async ({ messageId, category }) => {
        await this.media.setMediaCategory(messageId, category);
        return done;
      },
    );
    defineTool(
      server,
      actor,
      {
        name: 'react_to_message',
        description: "React to a message with one emoji, or take the studio's reaction back with null. The customer sees it; the bot keeps the conversation. Needs the 24-hour window open.",
        input: { messageId: z.string().min(1), ...reactionSchema.shape },
        effect: 'customer',
      },
      ({ messageId, emoji }) => this.reactions.react(messageId, emoji),
    );
    defineTool(
      server,
      actor,
      { name: 'get_bot_draft', description: "The bot's reply that waits for staff approval (supervised level), or null.", input: { conversationId }, effect: 'read' },
      ({ conversationId: id }) => this.drafts.pending(id),
    );
    defineTool(
      server,
      actor,
      {
        name: 'send_bot_draft',
        description: "Send the bot's draft to the customer: as the bot wrote it, or with `text` instead. The bot keeps the conversation.",
        input: { conversationId, turnId: z.string().min(1).describe('From get_bot_draft.'), ...sendBotDraftSchema.shape },
        effect: 'customer',
      },
      ({ conversationId: id, turnId, ...dto }) => this.drafts.send(id, turnId, actor, dto),
    );
    defineTool(
      server,
      actor,
      { name: 'discard_bot_draft', description: "Drop the bot's draft without sending it.", input: { conversationId, turnId: z.string().min(1).describe('From get_bot_draft.') }, effect: 'write' },
      async ({ conversationId: id, turnId }) => {
        await this.drafts.discard(id, turnId);
        return done;
      },
    );
  }
}
