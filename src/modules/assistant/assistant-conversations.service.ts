import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { McpConversation } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { toActionDto } from './assistant-action-store.service.js';
import { AssistantAgentService } from './assistant-agent.service.js';
import {
  NEW_CONVERSATION_TITLE,
  toConversationDto,
  toMessageDto,
} from './assistant-mappers.js';
import type {
  McpConversationDetailDto,
  McpConversationDto,
  SendMcpMessageResultDto,
} from './assistant.dto.js';

/** "נשמרות 30 השיחות האחרונות": pruned when a conversation is created, not by a scheduled job. */
const MAX_CONVERSATIONS_PER_STAFF = 30;
const TITLE_MAX = 60;

/** The staff member's own assistant conversations. Other people's read as missing. */
@Injectable()
export class AssistantConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly agent: AssistantAgentService,
  ) {}

  async list(actor: AuthUser): Promise<McpConversationDto[]> {
    const rows = await this.prisma.mcpConversation.findMany({
      where: { staffId: actor.id },
      orderBy: [
        { lastMessageAt: { sort: 'desc', nulls: 'last' } },
        { createdAt: 'desc' },
      ],
    });
    return rows.map(toConversationDto);
  }

  /** Powers the bubble's red "needs approval" badge: pending actions across all of the person's conversations. */
  pendingActionsCount(actor: AuthUser): Promise<number> {
    return this.prisma.mcpAction.count({
      where: { status: 'pending', conversation: { staffId: actor.id } },
    });
  }

  async create(actor: AuthUser): Promise<McpConversationDto> {
    const row = await this.prisma.mcpConversation.create({
      data: {
        staffId: actor.id,
        title: NEW_CONVERSATION_TITLE,
        channel: 'web',
      },
    });
    await this.prune(actor.id);
    return toConversationDto(row);
  }

  async get(id: string, actor: AuthUser): Promise<McpConversationDetailDto> {
    const conversation = await this.owned(id, actor);
    const [messages, actions] = await Promise.all([
      this.prisma.mcpMessage.findMany({
        where: { conversationId: id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.mcpAction.findMany({
        where: { conversationId: id },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return {
      conversation: toConversationDto(conversation),
      messages: messages.map(toMessageDto),
      actions: actions.map(toActionDto),
    };
  }

  async remove(id: string, actor: AuthUser): Promise<void> {
    await this.owned(id, actor);
    // Messages and actions go with it (cascade).
    await this.prisma.mcpConversation.delete({ where: { id } });
  }

  async send(
    id: string,
    actor: AuthUser,
    text: string,
  ): Promise<SendMcpMessageResultDto> {
    await this.owned(id, actor);
    // A fresh "שיחה חדשה" is named after its first message, without a round trip from the client.
    const first = !(await this.prisma.mcpMessage.findFirst({
      where: { conversationId: id },
      select: { id: true },
    }));
    if (first)
      await this.prisma.mcpConversation.update({
        where: { id },
        data: {
          title:
            text.length > TITLE_MAX ? `${text.slice(0, TITLE_MAX - 3)}…` : text,
        },
      });
    const { assistantMessage, actions } = await this.agent.runTurn({
      actor,
      conversationId: id,
      text,
    });
    return { assistantMessage, actions };
  }

  async markRead(id: string, actor: AuthUser): Promise<McpConversationDto> {
    await this.owned(id, actor);
    const row = await this.prisma.mcpConversation.update({
      where: { id },
      data: { lastReadAt: new Date() },
    });
    return toConversationDto(row);
  }

  private async owned(id: string, actor: AuthUser): Promise<McpConversation> {
    const row = await this.prisma.mcpConversation.findFirst({
      where: { id, staffId: actor.id },
    });
    if (!row)
      throw domainError(
        404,
        'assistant_conversation_not_found',
        'השיחה לא נמצאה.',
      );
    return row;
  }

  private async prune(staffId: string): Promise<void> {
    const stale = await this.prisma.mcpConversation.findMany({
      where: { staffId },
      // A chat nobody wrote in yet is the newest, so it is never the one dropped.
      orderBy: [
        { lastMessageAt: { sort: 'desc', nulls: 'first' } },
        { createdAt: 'desc' },
      ],
      skip: MAX_CONVERSATIONS_PER_STAFF,
      select: { id: true },
    });
    if (stale.length === 0) return;
    await this.prisma.mcpConversation.deleteMany({
      where: { id: { in: stale.map((c) => c.id) } },
    });
  }
}
