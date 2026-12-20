import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { draftOutcome } from '../../../domain/conversations/turn-log/turn-log.rules.js';
import { BotTurnLogService } from '../../../domain/conversations/turn-log/turn-log.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { ParkedQuestionsService } from '../../../domain/conversations/parked-questions/parked-questions.service.js';
import type { PendingBotDraftDto, SendBotDraftDto } from './draft.dto.js';

/**
 * The bot's drafts at the supervised level (docs/bot-spec, stage 6): staff send one as is, send it
 * edited, or drop it. The bot keeps the conversation either way; what staff changed is kept for the
 * approved improvement loop (stage 9).
 */
@Injectable()
export class BotDraftService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly log: BotTurnLogService,
    private readonly messenger: CustomerMessenger,
    private readonly conversations: ConversationsService,
    private readonly parked: ParkedQuestionsService,
  ) {}

  async pending(conversationId: string): Promise<PendingBotDraftDto> {
    const d = await this.log.pendingDraft(this.prisma, conversationId);
    return { draft: d ? { turnId: d.id, text: d.replyText!, createdAt: d.createdAt.toISOString() } : null };
  }

  async send(conversationId: string, turnId: string, staff: AuthUser, dto: SendBotDraftDto) {
    const draft = await this.log.pendingDraft(this.prisma, conversationId);
    if (!draft || draft.id !== turnId) throw domainError('bot_draft_not_pending');
    const text = dto.text ?? draft.replyText!;
    const end = draftOutcome(draft.replyText!, text);
    // Settled before sending, so two staff pressing send at once send it once.
    if (!(await this.prisma.$transaction((tx) => this.log.settleDraft(tx, turnId, end)))) throw domainError('bot_draft_not_pending');
    const conversation = await this.messenger.load(conversationId);
    const message = await this.messenger.sendText(
      conversation,
      text,
      end.outcome === 'draft_sent' ? { senderType: 'ai_bot' } : { senderType: 'staff', senderStaffId: staff.id },
    );
    return this.conversations.toMessageDto(message);
  }

  async discard(conversationId: string, turnId: string): Promise<void> {
    const draft = await this.log.pendingDraft(this.prisma, conversationId);
    if (!draft || draft.id !== turnId) throw domainError('bot_draft_not_pending');
    const settled = await this.prisma.$transaction(async (tx) => {
      if (!(await this.log.settleDraft(tx, turnId, { outcome: 'draft_discarded' }))) return false;
      // BC-087: the dropped draft told the customer staff would answer; the customer never heard it, so nothing waits.
      await this.parked.cancelForTurn(tx, turnId);
      return true;
    });
    if (!settled) throw domainError('bot_draft_not_pending');
  }
}
