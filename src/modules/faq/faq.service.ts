import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type { FaqDto, FaqInputDto } from './faq.dto.js';

const toDto = (row: {
  id: string;
  question: string;
  answer: string;
}): FaqDto => ({ id: row.id, question: row.question, answer: row.answer });
const notFound = () => domainError(404, 'faq_not_found', 'השאלה לא נמצאה.');

/** The studio's frequently asked questions. The bot answers from these (P4). */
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
    return toDto(await this.prisma.faq.create({ data: dto }));
  }

  async update(id: string, dto: FaqInputDto): Promise<FaqDto> {
    const updated = await this.prisma.faq.updateManyAndReturn({
      where: { id },
      data: dto,
    });
    if (updated.length === 0) throw notFound();
    return toDto(updated[0]!);
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.prisma.faq.deleteMany({ where: { id } });
    if (count === 0) throw notFound();
  }
}
