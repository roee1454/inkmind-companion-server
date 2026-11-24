import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { McpActionStatus } from '../../generated/prisma/enums.js';

const diffSchema = z.object({
  summary: z.string(),
  rows: z.array(
    z.object({ label: z.string(), before: z.string(), after: z.string() }),
  ),
});

export const mcpConversationSchema = z.object({
  id: z.string(),
  title: z.string(),
  channel: z.enum(['web', 'whatsapp']),
  lastMessageAt: z.iso.datetime().nullable(),
  /** Last time the staff member viewed the messages: the unread dot survives a reload. */
  lastReadAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const toolCallSummarySchema = z.object({
  toolName: z.string(),
  args: z.record(z.string(), z.unknown()),
  status: z.enum(['success', 'error', 'pending_approval']),
  summary: z.string(),
  rowCount: z.number().int().optional(),
  data: z.unknown().optional(),
});

export const mcpMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  role: z.enum(['owner', 'assistant']),
  body: z.string(),
  toolCalls: z.array(toolCallSummarySchema),
  createdAt: z.iso.datetime(),
});

export const mcpActionSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  messageId: z.string(),
  toolName: z.string(),
  args: z.record(z.string(), z.unknown()),
  status: z.enum(McpActionStatus),
  diff: diffSchema,
  executedAt: z.iso.datetime().nullable(),
  /** Until when the done action can be taken back (5 minutes after it ran). */
  undoExpiresAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const mcpConversationDetailSchema = z.object({
  conversation: mcpConversationSchema,
  messages: z.array(mcpMessageSchema),
  actions: z.array(mcpActionSchema),
});

export const sendMcpMessageSchema = z.object({
  text: z.string().min(1).max(4000),
});

export const editMcpActionSchema = z.object({
  editing: z.boolean(),
  /** Replaces the proposed arguments, for "edit" in the approval card. */
  args: z.record(z.string(), z.unknown()).optional(),
});

export const sendMcpMessageResultSchema = z.object({
  assistantMessage: mcpMessageSchema,
  actions: z.array(mcpActionSchema),
});

export const pendingActionsCountSchema = z.object({
  count: z.number().int(),
});

export class McpConversationDto extends createZodDto(mcpConversationSchema) {}
export class McpMessageDto extends createZodDto(mcpMessageSchema) {}
export class McpActionDto extends createZodDto(mcpActionSchema) {}
export class McpConversationDetailDto extends createZodDto(
  mcpConversationDetailSchema,
) {}
export class SendMcpMessageDto extends createZodDto(sendMcpMessageSchema) {}
export class SendMcpMessageResultDto extends createZodDto(
  sendMcpMessageResultSchema,
) {}
export class EditMcpActionDto extends createZodDto(editMcpActionSchema) {}
export class PendingActionsCountDto extends createZodDto(
  pendingActionsCountSchema,
) {}
