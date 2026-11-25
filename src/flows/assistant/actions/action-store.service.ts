import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { McpAction, Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { McpActionDto } from '../assistant.dto.js';
import type { McpActionDiff } from '../assistant.rules.js';

type Db = Pick<Prisma.TransactionClient, 'mcpAction'>;

/** Storage of proposed actions. Kept apart from the approval flow so the waitlist matcher can create one. */
@Injectable()
export class AssistantActionStore {
  constructor(private readonly prisma: PrismaService) {}

  async createPending(
    input: {
      conversationId: string;
      messageId: string;
      toolName: string;
      args: Record<string, unknown>;
      diff: McpActionDiff;
    },
    db: Db = this.prisma,
  ): Promise<McpActionDto> {
    const row = await db.mcpAction.create({
      data: {
        conversationId: input.conversationId,
        messageId: input.messageId,
        toolName: input.toolName,
        args: input.args as Prisma.InputJsonValue,
        diff: input.diff as unknown as Prisma.InputJsonValue,
        status: 'pending',
      },
    });
    return toActionDto(row);
  }

  /** An action of one of the actor's own conversations; anyone else's reads as missing. */
  async loadOwned(actionId: string, actor: AuthUser): Promise<McpAction> {
    const row = await this.prisma.mcpAction.findFirst({
      where: { id: actionId, conversation: { staffId: actor.id } },
    });
    if (!row) throw domainError(404, 'action_not_found', 'הפעולה לא נמצאה.');
    return row;
  }
}

export function toActionDto(row: McpAction): McpActionDto {
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    toolName: row.toolName,
    args: (row.args as Record<string, unknown> | null) ?? {},
    status: row.status,
    diff: (row.diff as unknown as McpActionDiff | null) ?? {
      summary: '',
      rows: [],
    },
    executedAt: row.executedAt?.toISOString() ?? null,
    undoExpiresAt: row.undoExpiresAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
