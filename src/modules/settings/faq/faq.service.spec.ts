import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../infra/prisma/prisma.service.js';
import { FaqService } from './faq.service.js';

describe('FaqService', () => {
  let service: FaqService;
  let mockPrisma: {
    faq: {
      findMany: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      updateManyAndReturn: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
  };

  beforeEach(() => {
    mockPrisma = {
      faq: {
        findMany: vi.fn(),
        create: vi.fn(),
        updateManyAndReturn: vi.fn(),
        deleteMany: vi.fn(),
      },
    };
    service = new FaqService(mockPrisma as unknown as PrismaService);
  });

  it('lists FAQs newest first', async () => {
    const rows = [
      { id: '1', question: 'Q1', answer: 'A1', createdAt: new Date() },
      { id: '2', question: 'Q2', answer: 'A2', createdAt: new Date() },
    ];
    mockPrisma.faq.findMany.mockResolvedValueOnce(rows);

    const result = await service.list();
    expect(result).toEqual([
      { id: '1', question: 'Q1', answer: 'A1' },
      { id: '2', question: 'Q2', answer: 'A2' },
    ]);
    expect(mockPrisma.faq.findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: 'desc' },
    });
  });

  it('creates an FAQ', async () => {
    mockPrisma.faq.create.mockResolvedValueOnce({
      id: '123',
      question: 'Q',
      answer: 'A',
    });

    const result = await service.create({ question: 'Q', answer: 'A' });
    expect(result).toEqual({ id: '123', question: 'Q', answer: 'A' });
  });

  it('updates an FAQ and throws 404 when not found', async () => {
    mockPrisma.faq.updateManyAndReturn.mockResolvedValueOnce([
      { id: '123', question: 'Q', answer: 'Updated' },
    ]);
    const updated = await service.update('123', {
      question: 'Q',
      answer: 'Updated',
    });
    expect(updated).toEqual({ id: '123', question: 'Q', answer: 'Updated' });

    mockPrisma.faq.updateManyAndReturn.mockResolvedValueOnce([]);
    await expect(
      service.update('999', { question: 'Q', answer: 'Updated' }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('removes an FAQ and throws 404 when not found', async () => {
    mockPrisma.faq.deleteMany.mockResolvedValueOnce({ count: 1 });
    await expect(service.remove('123')).resolves.toBeUndefined();

    mockPrisma.faq.deleteMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.remove('999')).rejects.toMatchObject({ status: 404 });
  });
});
