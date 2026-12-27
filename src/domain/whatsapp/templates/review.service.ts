import { Injectable, Logger } from '@nestjs/common';
import type { TemplateWording } from '../../../generated/prisma/client.js';
import type { MetaMessageTemplate } from '../../../integrations/whatsapp/whatsapp.types.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { NotificationsService } from '../../notifications/notifications.service.js';
import { WhatsAppGateway } from '../whatsapp.gateway.service.js';
import { TEMPLATE_CATALOG } from './catalog.rules.js';
import {
  afterMetaReport,
  statusAfterEvent,
  wordingNotice,
  wordingState,
  type MetaReport,
} from './wording.rules.js';

/** A wording missing from Meta's list this long after it was sent there is gone, not still on its way into the list. */
const LISTED_WITHIN_MS = 5 * 60_000;

/** The page of a template in the app's bot settings. */
export const wordingLink = (templateKey: string): string => `/settings/customer-bot/templates/${templateKey}`;

const realReason = (reason: string | null | undefined): string | null => (reason && reason !== 'NONE' ? reason : null);

/**
 * Meta's answers about the wordings staff sent it (BC-101): a webhook, the list read when the app opens the page, and
 * a periodic check all end in `apply`, which moves the wording, puts an approved one in use and tells staff.
 */
@Injectable()
export class WordingReview {
  private readonly logger = new Logger(WordingReview.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly notifications: NotificationsService,
  ) {}

  /** True when the event was about a wording of the studio, and staff were told what it means for them. */
  async fromWebhook(event: { field: string; event: string | null; details: Record<string, string> }): Promise<boolean> {
    const name = event.details.message_template_name;
    if (!name) return false;
    const row = await this.prisma.templateWording.findUnique({ where: { metaName: name } });
    if (!row) return false;

    if (event.field === 'message_template_status_update') {
      const status = statusAfterEvent(event.event);
      if (!status) return false;
      // The status event does not say which category Meta filed the template under; its list does.
      const listed = await this.listed(name);
      await this.apply(row, { status, category: listed?.category, reason: event.details.reason ?? listed?.rejected_reason });
      return true;
    }
    if (event.field === 'template_category_update') {
      if (event.details.new_category) await this.apply(row, { category: event.details.new_category });
      // An early warning (`correct_category`) changes nothing yet: the account's general notice tells staff.
      return !event.details.correct_category;
    }
    return false;
  }

  /** The periodic check: a webhook can be lost, so a waiting wording is also looked up. */
  async checkWaiting(): Promise<void> {
    const waiting = await this.prisma.templateWording.count({ where: { metaStatus: { in: ['PENDING', 'IN_APPEAL'] } } });
    if (!waiting || !this.gateway.managesTemplates()) return;
    await this.reconcile(await this.gateway.metaTemplates().list());
  }

  /** Brings every wording up to date with Meta's list of the account's templates. */
  async reconcile(listed: readonly MetaMessageTemplate[]): Promise<void> {
    const byName = new Map(listed.map((t) => [t.name, t]));
    for (const row of await this.prisma.templateWording.findMany()) {
      const meta = byName.get(row.metaName);
      if (meta) await this.apply(row, { status: meta.status, category: meta.category, reason: meta.rejected_reason });
      else if (row.metaId && Date.now() - row.submittedAt.getTime() > LISTED_WITHIN_MS) await this.apply(row, { status: 'DELETED' });
    }
  }

  async apply(row: TemplateWording, report: MetaReport): Promise<void> {
    const next = afterMetaReport(row, report);
    const rejectedReason = wordingState(next) === 'rejected' ? (realReason(report.reason) ?? row.rejectedReason) : null;
    if (next.metaStatus === row.metaStatus && next.category === row.category && next.inUse === row.inUse && rejectedReason === row.rejectedReason) return;

    const answered = wordingState(row) === 'waiting' && wordingState(next) !== 'waiting';
    const takesOver = next.inUse && !row.inUse;
    const moved = await this.prisma.$transaction(async (tx) => {
      // The webhook and a list can report the same decision at once: only the one that finds the row unmoved acts on it.
      const { count } = await tx.templateWording.updateMany({
        where: { id: row.id, metaStatus: row.metaStatus, category: row.category },
        data: {
          metaStatus: next.metaStatus,
          category: next.category,
          inUse: next.inUse && row.inUse,
          rejectedReason,
          ...(answered ? { decidedAt: new Date() } : {}),
        },
      });
      if (!count) return false;
      if (takesOver) {
        await tx.templateWording.updateMany({ where: { templateKey: row.templateKey, language: row.language, inUse: true }, data: { inUse: false } });
        await tx.templateWording.update({ where: { id: row.id }, data: { inUse: true } });
      }
      return true;
    });
    if (!moved || !next.outcome) return;

    const label = TEMPLATE_CATALOG[row.templateKey]?.label ?? row.templateKey;
    await this.notifications
      .create({ ...wordingNotice(next.outcome, { label, language: row.language, reason: rejectedReason }), link: wordingLink(row.templateKey) })
      .catch((error: unknown) => this.logger.warn(`wording notice failed: ${String(error)}`));
  }

  private async listed(name: string): Promise<MetaMessageTemplate | undefined> {
    if (!this.gateway.managesTemplates()) return undefined;
    try {
      return (await this.gateway.metaTemplates().list()).find((t) => t.name === name);
    } catch (error) {
      this.logger.warn(`could not read ${name} from Meta: ${String(error)}`);
      return undefined;
    }
  }
}
