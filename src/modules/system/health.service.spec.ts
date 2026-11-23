import { HealthService } from './health.service.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';

const prismaWith = (query: () => Promise<unknown>) =>
  ({ $queryRaw: query }) as unknown as PrismaService;

describe('HealthService', () => {
  it('reports the database as up when the query succeeds', async () => {
    const service = new HealthService(
      prismaWith(() => Promise.resolve([{ '?column?': 1 }])),
    );
    await expect(service.check()).resolves.toMatchObject({
      status: 'ok',
      database: 'up',
    });
  });

  it('reports the database as down instead of throwing when the query fails', async () => {
    const service = new HealthService(
      prismaWith(() => Promise.reject(new Error('connection refused'))),
    );
    await expect(service.check()).resolves.toMatchObject({
      status: 'ok',
      database: 'down',
    });
  });
});
