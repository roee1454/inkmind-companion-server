import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import type { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { ParkedQuestionsService } from '../../../domain/conversations/parked-questions/parked-questions.service.js';
import { FaqService } from '../../../domain/faq/faq.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import type { AnswerParkedQuestionDto, ParkedQuestionDto, ParkedQuestionsQueryDto, ResolveParkedQuestionDto } from './parked-questions.dto.js';

type Row = Awaited<ReturnType<ParkedQuestionsService['list']>>[number];

/**
 * BC-087: staff answer a question the bot parked. The answer goes to the customer without taking the conversation
 * from the bot, and without dropping the bot's turn that may be waiting: it is about another subject.
 */
@Injectable()
export class ParkedQuestionActions {
  /** Answers on their way to WhatsApp, by question: a second press waits for the first instead of sending again. */
  private readonly inFlight = new Map<string, Promise<MessageDto>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly parked: ParkedQuestionsService,
    private readonly messenger: CustomerMessenger,
    private readonly gateway: WhatsAppGateway,
    private readonly messages: MessagesService,
    private readonly conversations: ConversationsService,
    private readonly faq: FaqService,
  ) {}

  async list(query: ParkedQuestionsQueryDto): Promise<{ questions: ParkedQuestionDto[] }> {
    const rows = await this.parked.list({ open: query.state === 'open', ...(query.conversationId ? { conversationId: query.conversationId } : {}) });
    return { questions: rows.map(toDto) };
  }

  async answer(id: string, staff: AuthUser, dto: AnswerParkedQuestionDto): Promise<MessageDto> {
    if (!dto.text.trim()) throw domainError('empty_message');
    if (dto.clientId) {
      const sent = await this.messages.findByClientId(dto.clientId);
      if (sent) return this.conversations.toMessageDto(sent);
    }
    const running = this.inFlight.get(id);
    if (running) return running;
    const sending = this.send(id, staff, dto);
    this.inFlight.set(id, sending);
    try {
      return await sending;
    } finally {
      this.inFlight.delete(id);
    }
  }

  private async send(id: string, staff: AuthUser, dto: AnswerParkedQuestionDto): Promise<MessageDto> {
    const question = await this.parked.find(id);
    if (!question) throw domainError('parked_question_not_found');
    if (!ParkedQuestionsService.isOpen(question.state)) throw domainError('parked_question_not_open');
    const conversation = await this.messenger.load(question.conversationId);
    if (conversation.control === 'blocked') throw domainError('conversation_blocked');
    let wamid: string;
    try {
      ({ wamid } = await this.gateway.client().sendText({ to: this.messenger.phoneOf(conversation), body: dto.text }));
    } catch (error) {
      // A closed window answers 409 `whatsapp_window_closed`; the question stays open for a template and `resolve`.
      throw this.messenger.failure(error, 'עברו 24 שעות מההודעה האחרונה של הלקוח, אז וואטסאפ מאפשר לשלוח רק תבנית.', 'שליחת התשובה נכשלה');
    }
    const message = await this.messenger.store(conversation.id, wamid, dto.text, 'text', { senderType: 'staff', senderStaffId: staff.id, clientId: dto.clientId });
    const done = await this.prisma.$transaction((tx) =>
      this.parked.move(tx, id, 'staff_answered', 'staff', staff.id, { answerText: dto.text, answerMessageId: message.id, answeredById: staff.id, answeredAt: new Date() }),
    );
    if (dto.saveAsFaq) await this.faq.create({ question: dto.saveAsFaq.question, answer: dto.text.trim() });
    return this.conversations.toMessageDto({ ...message, answered: done.ok ? { id } : null });
  }

  async resolve(id: string, staff: AuthUser, dto: ResolveParkedQuestionDto): Promise<void> {
    const question = await this.parked.find(id);
    if (!question) throw domainError('parked_question_not_found');
    if (!ParkedQuestionsService.isOpen(question.state)) throw domainError('parked_question_not_open');
    if (dto.messageId) {
      const m = await this.prisma.message.findFirst({ where: { id: dto.messageId, conversationId: question.conversationId, direction: 'outbound', senderType: 'staff' }, select: { id: true } });
      if (!m) throw domainError('parked_answer_message_invalid');
    }
    const r = await this.prisma.$transaction((tx) =>
      this.parked.move(tx, id, 'staff_resolved', 'staff', staff.id, {
        resolution: dto.how,
        answeredById: staff.id,
        answeredAt: new Date(),
        ...(dto.messageId ? { answerMessageId: dto.messageId } : {}),
      }),
    );
    if (!r.ok) throw domainError('parked_question_not_open');
  }
}

function toDto(q: Row): ParkedQuestionDto {
  const r = q.bookingRequest;
  return {
    id: q.id,
    conversationId: q.conversationId,
    customerId: q.customerId,
    customerName: q.customer.name,
    topic: q.topic,
    question: q.question,
    customerWords: q.customerWords,
    messageId: q.messageId,
    state: q.state,
    askCount: q.askCount,
    createdAt: q.createdAt.toISOString(),
    lastAskedAt: q.lastAskedAt.toISOString(),
    request: r ? { id: r.id, state: r.state, kind: r.kind, artistName: r.staff?.name ?? null } : null,
    windowExpiresAt: q.conversation.whatsappWindowExpiresAt?.toISOString() ?? null,
    language: q.conversation.language,
    answer: q.state === 'answered' && q.answerText && q.answeredAt ? { text: q.answerText, at: q.answeredAt.toISOString(), byName: q.answeredBy?.name ?? null } : null,
  };
}
