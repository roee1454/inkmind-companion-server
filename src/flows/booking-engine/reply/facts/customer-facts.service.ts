import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { type FaqLocation, faqLocationSchema } from '../../../../domain/faq/faq.dto.js';
import { appointmentMachineState } from '../../../../domain/appointments/machine/machine.rules.js';
import { bookingRequestMachine } from '../../../../domain/booking-requests/machine/machine.rules.js';
import { botTextsSchema } from '../../../../domain/settings/settings.rules.js';
import type { SettingsService } from '../../../../domain/settings/settings.service.js';
import { PrismaService } from '../../../../platform/prisma/prisma.service.js';
import { depositAmountFor } from '../../booking-engine.rules.js';
import type { ReplyInput } from '../reply.rules.js';
import { slotVars } from '../text.rules.js';
import { ALREADY_CANCELLED, type BookedAppointment, bookedLine } from './booked.rules.js';

const KIND_WORD = { consultation: 'פגישת ייעוץ', session: 'קעקוע', touch_up: 'תיקון' } as const;
/** Appointments ahead that a reply may name. */
const MAX_APPOINTMENTS = 5;
const CANCELLED_DAYS = 30;

/** What a reply may state about the customer and the studio beside what the turn itself did. */
@Injectable()
export class CustomerFacts {
  constructor(private readonly prisma: PrismaService) {}

  /** The customer's appointments ahead, soonest first, each with whose it is and what it still waits for. */
  async appointments(customerId: string): Promise<string[]> {
    const rows = await this.prisma.appointment.findMany({
      where: { customerId, status: { in: ['pending', 'confirmed'] }, startTime: { gte: new Date() } },
      orderBy: { startTime: 'asc' },
      take: MAX_APPOINTMENTS,
      select: { id: true },
    });
    const lines: string[] = [];
    for (const { id } of rows) lines.push(await this.appointment(id));
    return lines.map((line) => `תור של הלקוח: ${line}`);
  }

  /** An appointment cancelled lately, so "is it cancelled?" is answered from what happened. */
  private async cancelledLately(customerId: string): Promise<string[]> {
    const last = await this.prisma.appointment.findFirst({
      where: { customerId, status: 'cancelled', updatedAt: { gte: new Date(Date.now() - CANCELLED_DAYS * 86_400_000) } },
      orderBy: { updatedAt: 'desc' },
    });
    // A moved appointment is stored as cancelled too, and to the customer it never was.
    return last && appointmentMachineState(last) !== 'moved' ? [`${ALREADY_CANCELLED}: ${await this.appointment(last.id)}`] : [];
  }

  /** The appointments of the customer of a request, which stand when the request is closed. */
  async standing(requestId: string): Promise<string[]> {
    const r = await this.prisma.bookingRequest.findUnique({ where: { id: requestId }, select: { customerId: true } });
    return r ? this.appointments(r.customerId) : [];
  }

  /** One appointment in a line: "קעקוע ביום שישי 25.12 ב־10:00 אצל רואי, בשביל שירן". */
  async appointment(id: string): Promise<string> {
    const a = await this.prisma.appointment.findUniqueOrThrow({
      where: { id },
      include: { staff: { select: { name: true } }, deposit: { select: { state: true } }, healthForms: { orderBy: { createdAt: 'desc' }, take: 1, select: { state: true } } },
    });
    const booked: BookedAppointment = {
      kind: a.kind,
      start: a.startTime,
      artistName: a.staff?.name ?? null,
      participant: a.participant,
      state: appointmentMachineState(a),
      deposit: a.deposit?.state ?? null,
      form: a.healthForms[0]?.state ?? null,
    };
    return bookedLine(booked);
  }

  /** Where the studio is on the map: the place of its address entry in the FAQ (BC-178), or null when no entry has one. */
  async place(): Promise<FaqLocation | null> {
    const entry = await this.prisma.faq.findFirst({ where: { location: { not: Prisma.DbNull } }, orderBy: { createdAt: 'asc' }, select: { location: true } });
    return faqLocationSchema.nullable().parse(entry?.location ?? null);
  }

  /** B-77: no open request and no appointment ahead: a customer who only asked something. */
  async nothingOpen(conversationId: string | null): Promise<boolean> {
    if (!conversationId) return false;
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { customerId: true } });
    if (!conversation) return false;
    const [requests, appointments] = await Promise.all([
      this.prisma.bookingRequest.count({ where: { customerId: conversation.customerId, state: { notIn: [...bookingRequestMachine.final] } } }),
      this.prisma.appointment.count({ where: { customerId: conversation.customerId, status: { in: ['pending', 'confirmed'] }, startTime: { gte: new Date() } } }),
    ]);
    return requests === 0 && appointments === 0;
  }

  /** What a free answer may state: the customer's appointments, how prices are given, an estimate already given. */
  async forAnswer(
    conversationId: string | null,
    request: ReplyInput['request'],
    settings: Awaited<ReturnType<SettingsService['get']>>,
  ): Promise<string[]> {
    const facts = ['מחיר: המקעקע נותן הערכת מחיר אחרי שהוא רואה תיאור, מיקום על הגוף וגודל; מחיר סופי נקבע בסטודיו'];
    // B-56: the studio's own policies, so a plain question is answered instead of "I'll check".
    if (settings.studioName.trim()) facts.push(`שם הסטודיו: ${settings.studioName.trim()}`);
    facts.push(`ביטול או הזזה של תור: אפשר עד ${settings.cancellationCutoffHours} שעות לפני; קרוב יותר מזה הסטודיו מטפל בזה`);
    if (settings.healingPeriodDays) facts.push(`זמן החלמה משוער: ${settings.healingPeriodDays} ימים`);
    if (settings.touchUpPolicy === 'free_within_days' && settings.touchUpFreeDays) facts.push(`טאצ'אפ: בחינם עד ${settings.touchUpFreeDays} ימים אחרי הקעקוע`);
    if (settings.paymentInstructions?.trim()) facts.push(`איך משלמים מקדמה: ${settings.paymentInstructions.trim()}`);
    const { arrivalInfo, tattooPreparation } = botTextsSchema.parse(settings.botTexts);
    if (arrivalInfo.trim()) facts.push(`איך מגיעים: ${arrivalInfo.trim()}`);
    if (tattooPreparation.trim()) facts.push(`הכנה לקעקוע: ${tattooPreparation.trim()}`);
    for (const f of await this.prisma.faq.findMany({ orderBy: { createdAt: 'asc' }, select: { question: true, answer: true } }))
      facts.push(`שאלה נפוצה: ${f.question} תשובת הסטודיו: ${f.answer}`);
    if (request?.estimate) facts.push(...estimateLines(request.estimate));
    else facts.push('מקדמה לקעקוע: לכל עבודה סכום משלה, והמקעקע קובע אותו עם ההערכה');
    const consultation = depositAmountFor('consultation', null, settings.depositConsultation);
    facts.push(consultation ? `מקדמה לפגישת ייעוץ: ${consultation} ₪` : 'פגישת ייעוץ: בלי מקדמה');
    // F4, "what did we agree": the open request as it stands.
    if (request?.kind || request?.artistName || request?.proposedStart) {
      const v = request.proposedStart ? slotVars(request.proposedStart) : null;
      facts.push(
        `הבקשה הפתוחה: ${request.kind ? KIND_WORD[request.kind] : 'עוד לא נבחר סוג'}${request.artistName ? ` אצל ${request.artistName}` : ''}${v ? `, מועד מוצע יום ${v.weekday} ${v.date} ב־${v.time}` : ''}`,
      );
    }
    if (!conversationId) return facts;
    const conversation = await this.prisma.conversation.findUnique({ where: { id: conversationId }, select: { customerId: true } });
    if (conversation) facts.push(...(await this.appointments(conversation.customerId)), ...(await this.cancelledLately(conversation.customerId)));
    return facts;
  }
}

function estimateLines(e: NonNullable<NonNullable<ReplyInput['request']>['estimate']>): string[] {
  return [
    ...(e.priceMin === null ? [] : [`הערכת המחיר שנתן המקעקע: ${e.priceMin}-${e.priceMax} ₪`]),
    `משך משוער: ${e.durationMinutes} דקות`,
    ...(e.deposit ? [`המקדמה לעבודה הזאת: ${e.deposit} ₪, והיא יורדת מהמחיר הסופי`] : []),
  ];
}
