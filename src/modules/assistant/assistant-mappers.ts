import type {
  McpConversation,
  McpMessage,
} from '../../generated/prisma/client.js';
import type { McpConversationDto, McpMessageDto } from './assistant.dto.js';
import type { McpToolCallSummary } from './assistant.types.js';

export const NEW_CONVERSATION_TITLE = 'שיחה חדשה';

export function toConversationDto(row: McpConversation): McpConversationDto {
  return {
    id: row.id,
    title: row.title || NEW_CONVERSATION_TITLE,
    channel: row.channel,
    lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
    lastReadAt: row.lastReadAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toMessageDto(row: McpMessage): McpMessageDto {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role,
    body: row.body || '',
    toolCalls: (row.toolCalls as McpToolCallSummary[] | null) ?? [],
    createdAt: row.createdAt.toISOString(),
  };
}
