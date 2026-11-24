import { HttpException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import {
  AssistantActionStore,
  toActionDto,
} from './assistant-action-store.service.js';
import { AssistantToolRegistry } from './assistant-tool-registry.service.js';
import type { McpActionDto } from './assistant.dto.js';
import type { McpActionDiff } from './assistant.rules.js';

const UNDO_WINDOW_MS = 5 * 60 * 1000;

/**
 * Approval of the assistant's proposals. `execute` and `cancel` are the only paths that reach a tool
 * set's `commit`, always as the staff member who approved.
 */
@Injectable()
export class AssistantActionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: AssistantActionStore,
    private readonly registry: AssistantToolRegistry,
  ) {}

  /** Runs the real mutation of a `pending` or `editing` action and locks it into `done` with a 5-minute undo window. */
  async execute(actionId: string, actor: AuthUser): Promise<McpActionDto> {
    const action = await this.store.loadOwned(actionId, actor);
    // The status flip is the lock: a double tap or two tabs run the mutation once.
    const claimed = await this.prisma.mcpAction.updateMany({
      where: { id: actionId, status: { in: ['pending', 'editing'] } },
      data: { status: 'executing' },
    });
    if (claimed.count === 0)
      throw domainError(409, 'action_already_handled', 'הפעולה כבר טופלה.');

    const args = (action.args as Record<string, unknown> | null) ?? {};
    try {
      const resultMessage = await this.registry.commit(
        action.toolName,
        args,
        actor,
      );
      const now = new Date();
      const diff = (action.diff as unknown as McpActionDiff | null) ?? {
        summary: '',
        rows: [],
      };
      const done = await this.prisma.mcpAction.update({
        where: { id: actionId },
        data: {
          status: 'done',
          executedAt: now,
          undoExpiresAt: new Date(now.getTime() + UNDO_WINDOW_MS),
          diff: {
            ...diff,
            summary: `${diff.summary} — ${resultMessage}`,
          } as unknown as Prisma.InputJsonValue,
        },
      });
      return toActionDto(done);
    } catch (error) {
      await this.prisma.mcpAction.update({
        where: { id: actionId },
        data: { status: 'pending' },
      });
      // A tool's own Hebrew message ("the slot is taken") reaches the person; the action stays pending to retry or edit.
      throw error instanceof HttpException
        ? error
        : domainError(
            422,
            'action_failed',
            error instanceof Error && error.message
              ? error.message
              : 'שגיאה בביצוע הפעולה.',
          );
    }
  }

  async cancel(actionId: string, actor: AuthUser): Promise<McpActionDto> {
    await this.store.loadOwned(actionId, actor);
    const row = await this.prisma.mcpAction.update({
      where: { id: actionId },
      data: { status: 'cancelled' },
    });
    return toActionDto(row);
  }

  async setEditing(
    actionId: string,
    actor: AuthUser,
    editing: boolean,
    args?: Record<string, unknown>,
  ): Promise<McpActionDto> {
    const action = await this.store.loadOwned(actionId, actor);
    if (action.status !== 'pending' && action.status !== 'editing')
      throw domainError(409, 'action_already_handled', 'הפעולה כבר טופלה.');
    const row = await this.prisma.mcpAction.update({
      where: { id: actionId },
      data: {
        status: editing ? 'editing' : 'pending',
        args: args as Prisma.InputJsonValue | undefined,
      },
    });
    return toActionDto(row);
  }

  /**
   * Within the undo window the action is marked cancelled, without an inverse mutation: a sent
   * WhatsApp message cannot be unsent and the other writes have no universal inverse. Staff can ask
   * the assistant to reverse a specific action, which goes back through the normal approval.
   */
  async undo(actionId: string, actor: AuthUser): Promise<McpActionDto> {
    const action = await this.store.loadOwned(actionId, actor);
    if (action.status !== 'done')
      throw domainError(
        409,
        'action_not_undoable',
        'הפעולה אינה במצב שניתן לבטל.',
      );
    if (!action.undoExpiresAt || action.undoExpiresAt.getTime() < Date.now())
      throw domainError(409, 'undo_window_closed', 'חלון הביטול הסתיים.');
    const row = await this.prisma.mcpAction.update({
      where: { id: actionId },
      data: { status: 'cancelled' },
    });
    return toActionDto(row);
  }
}
