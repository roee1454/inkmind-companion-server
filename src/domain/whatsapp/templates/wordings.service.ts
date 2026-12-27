import { randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { TemplateWording } from '../../../generated/prisma/client.js';
import type { CreatedTemplate } from '../../../integrations/whatsapp/template-management.client.js';
import { WhatsAppApiError } from '../../../integrations/whatsapp/whatsapp.client.js';
import type { MetaMessageTemplate } from '../../../integrations/whatsapp/whatsapp.types.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { isUniqueViolation } from '../../../platform/prisma/prisma-errors.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { WhatsAppGateway } from '../whatsapp.gateway.service.js';
import { TEMPLATE_CATALOG, type TemplateInfo } from './catalog.rules.js';
import { WordingReview } from './review.service.js';
import {
  WORDING_LANGUAGES,
  compileWording,
  fillWording,
  namedBody,
  rejectionText,
  tidyWording,
  wordingLanguage,
  wordingMetaName,
  wordingProblem,
  wordingState,
  type WordingLanguage,
} from './wording.rules.js';
import type { SubmitWordingDto, TemplateWordingDto, TemplateWordingsDto, UseWordingDto } from './wordings.dto.js';

const variablesSchema = z.array(z.string());

type WordingRow = TemplateWording & { submittedBy: { name: string } | null };
const WITH_SENDER = { submittedBy: { select: { name: true } } } as const;

/** What a send of a template passes to Meta. `body` is the text the customer reads, known only for a wording. */
export interface TemplateToSend {
  name: string;
  params: string[];
  body: string | null;
}

/**
 * The wordings staff write for the studio's templates and send to Meta for approval (BC-101), and which one a send
 * uses. Each wording is a template of its own on Meta, so the one in use keeps going out until another is approved.
 */
@Injectable()
export class TemplateWordings {
  private readonly logger = new Logger(TemplateWordings.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly review: WordingReview,
  ) {}

  /** Every template with its original on Meta and the wordings sent for it, brought up to date with Meta first. */
  async list(): Promise<TemplateWordingsDto> {
    const canSubmit = this.gateway.managesTemplates();
    let listed: MetaMessageTemplate[] = [];
    if (canSubmit) {
      try {
        listed = await this.gateway.metaTemplates().list();
      } catch (error) {
        this.logger.warn(`could not read the templates from Meta: ${String(error)}`);
        throw domainError('whatsapp_connection_failed', 'לא הצלחתי לקרוא את התבניות ממטא. כדאי לנסות שוב.');
      }
      await this.review.reconcile(listed);
    }
    const rows = await this.prisma.templateWording.findMany({ orderBy: { submittedAt: 'desc' }, include: WITH_SENDER });
    return {
      canSubmit,
      templates: Object.entries(TEMPLATE_CATALOG).map(([key, info]) => ({
        key,
        label: info.label,
        description: info.description,
        step: info.step,
        variables: info.variables,
        languages: WORDING_LANGUAGES.map((language) => languageView(key, info, language, listed, rows)),
      })),
    };
  }

  /** Sends a new wording to Meta's review. The wording in use is not touched until Meta approves this one. */
  async submit(staff: AuthUser, dto: SubmitWordingDto): Promise<TemplateWordingDto> {
    const info = TEMPLATE_CATALOG[dto.templateKey];
    if (!info) throw domainError('template_not_found');
    const body = tidyWording(dto.body);
    const problem = wordingProblem(body, info.variables);
    if (problem) throw domainError('template_wording_invalid', problem);
    const client = this.gateway.metaTemplates();

    const { text, order } = compileWording(body);
    const metaName = wordingMetaName(dto.templateKey, randomBytes(4).toString('hex'));
    let row: TemplateWording;
    try {
      // The row comes first: its unique index is what stops two wordings of one template from waiting together.
      row = await this.prisma.templateWording.create({
        data: { templateKey: dto.templateKey, language: dto.language, body, variables: order, metaName, metaStatus: 'PENDING', category: 'UTILITY', submittedById: staff.id },
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw domainError('template_wording_waiting');
      throw error;
    }
    let created: CreatedTemplate;
    try {
      created = await client.create({
        name: metaName,
        language: dto.language,
        category: 'UTILITY',
        text,
        examples: order.map((key) => info.variables.find((v) => v.key === key)!.example[dto.language]),
      });
    } catch (error) {
      await this.prisma.templateWording.delete({ where: { id: row.id } });
      const why = error instanceof WhatsAppApiError ? (error.userMessage ?? error.message) : 'אין תשובה ממטא, כדאי לנסות שוב';
      throw domainError('template_submit_failed', `מטא לא קיבלה את הנוסח: ${why}`);
    }
    row = await this.prisma.templateWording.update({ where: { id: row.id }, data: { metaId: created.id } });
    // Meta sometimes answers at once, and it says here which category it filed the wording under.
    await this.review.apply(row, { status: created.status, category: created.category });
    return toDto(await this.prisma.templateWording.findUniqueOrThrow({ where: { id: row.id }, include: WITH_SENDER }));
  }

  /** Chooses what customers get for a template and language: an approved wording, or the original. */
  async use(dto: UseWordingDto): Promise<void> {
    if (!TEMPLATE_CATALOG[dto.templateKey]) throw domainError('template_not_found');
    const scope = { templateKey: dto.templateKey, language: dto.language };
    await this.prisma.$transaction(async (tx) => {
      if (dto.wordingId) {
        const row = await tx.templateWording.findFirst({ where: { id: dto.wordingId, ...scope } });
        if (!row) throw domainError('template_wording_not_found');
        if (wordingState(row) !== 'approved') throw domainError('template_wording_not_approved');
      }
      await tx.templateWording.updateMany({ where: { ...scope, inUse: true }, data: { inUse: false } });
      if (dto.wordingId) await tx.templateWording.update({ where: { id: dto.wordingId }, data: { inUse: true } });
    });
  }

  /** Removes a wording here and on Meta. One that was in use gives its place back to the original. */
  async withdraw(id: string): Promise<void> {
    const row = await this.prisma.templateWording.findUnique({ where: { id } });
    if (!row) throw domainError('template_wording_not_found');
    if (row.metaId && this.gateway.managesTemplates()) {
      try {
        await this.gateway.metaTemplates().remove(row.metaId, row.metaName);
      } catch (error) {
        // Meta refuses to delete what is already gone or disabled, and the row goes either way. When Meta could not
        // be reached the row stays, so the wording is not left behind on the account with nothing here to show it.
        if (!(error instanceof WhatsAppApiError) || error.httpStatus >= 500)
          throw domainError('template_submit_failed', 'לא הצלחתי למחוק את הנוסח במטא. כדאי לנסות שוב.');
        this.logger.warn(`${row.metaName} was not deleted on Meta: ${error.message}`);
      }
    }
    await this.prisma.templateWording.delete({ where: { id } });
  }

  /**
   * What to send for a template: the wording in use with the values in its own order, or the original as it was
   * asked for. `params` are the values in the order the original takes them.
   */
  async resolve(templateKey: string, language: string | undefined, params: readonly string[]): Promise<TemplateToSend> {
    const original: TemplateToSend = { name: templateKey, params: [...params], body: null };
    const info = TEMPLATE_CATALOG[templateKey];
    const lang = wordingLanguage(language ?? 'he');
    if (!info || !lang) return original;
    const row = await this.prisma.templateWording.findFirst({ where: { templateKey, language: lang, inUse: true } });
    if (!row) return original;
    const values = Object.fromEntries(info.variables.map((v, i) => [v.key, params[i] ?? '']));
    const ordered = variablesSchema.parse(row.variables).map((key) => values[key] ?? '');
    // Meta refuses an empty value: a wording that needs one the caller did not give is not sent.
    if (ordered.some((value) => !value.trim())) return original;
    return { name: row.metaName, params: ordered, body: fillWording(row.body, values) };
  }

  /** Every wording, for a reader that has Meta's templates and needs to know which of them are wordings. */
  all(): Promise<TemplateWording[]> {
    return this.prisma.templateWording.findMany();
  }
}

function toDto(row: WordingRow): TemplateWordingDto {
  const state = wordingState(row);
  return {
    id: row.id,
    templateKey: row.templateKey,
    language: row.language as WordingLanguage,
    body: row.body,
    state,
    inUse: row.inUse,
    reason: state === 'rejected' ? rejectionText(row.rejectedReason) : null,
    submittedAt: row.submittedAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
    submittedByName: row.submittedBy?.name ?? null,
  };
}

function languageView(
  key: string,
  info: TemplateInfo,
  language: WordingLanguage,
  listed: readonly MetaMessageTemplate[],
  rows: readonly WordingRow[],
): TemplateWordingsDto['templates'][number]['languages'][number] {
  const meta = listed.find((t) => t.name === key && t.language === language);
  const text = meta?.components?.find((c) => c.type === 'BODY')?.text;
  const original = meta && text ? { body: namedBody(text, info.variables.map((v) => v.key)), approved: meta.status === 'APPROVED' } : null;
  const wordings = rows.filter((r) => r.templateKey === key && r.language === language).map(toDto);
  return {
    language,
    original,
    sent: wordings.some((w) => w.inUse) ? 'wording' : original?.approved ? 'original' : 'none',
    wordings,
  };
}
