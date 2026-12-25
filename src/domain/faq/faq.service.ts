import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { type Faq, Prisma } from '../../generated/prisma/client.js';
import { type FaqDto, type FaqInputDto, faqLocationSchema } from './faq.dto.js';

const toDto = (row: Faq): FaqDto => ({
  id: row.id,
  question: row.question,
  answer: row.answer,
  location: faqLocationSchema.nullable().parse(row.location),
});
const toRow = ({ location, ...text }: FaqInputDto) => ({
  ...text,
  ...(location === undefined ? {} : { location: location ?? Prisma.DbNull }),
});
const notFound = () => domainError('faq_not_found');

/** The studio's frequently asked questions. The bot answers from these. */
@Injectable()
export class FaqService {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first. */
  async list(): Promise<FaqDto[]> {
    return (
      await this.prisma.faq.findMany({ orderBy: { createdAt: 'desc' } })
    ).map(toDto);
  }

  async create(dto: FaqInputDto): Promise<FaqDto> {
    return toDto(await this.prisma.faq.create({ data: toRow(dto) }));
  }

  async update(id: string, dto: FaqInputDto): Promise<FaqDto> {
    const updated = await this.prisma.faq.updateManyAndReturn({
      where: { id },
      data: toRow(dto),
    });
    if (updated.length === 0) throw notFound();
    return toDto(updated[0]!);
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.prisma.faq.deleteMany({ where: { id } });
    if (count === 0) throw notFound();
  }
}
