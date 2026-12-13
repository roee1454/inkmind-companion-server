import type { ConfigService } from '@nestjs/config';
import type { Env } from '../../platform/config/env.schema.js';
import type { PrismaService } from '../../platform/prisma/prisma.service.js';
import { DevToolsService, RESET_PLAN } from './dev-tools.service.js';

const make = (enabled: boolean) => {
  const executed: string[] = [];
  const tx = {
    $executeRawUnsafe: (sql: string) => {
      executed.push(sql);
      return Promise.resolve(3);
    },
  };
  const prisma = {
    $transaction: (fn: (t: typeof tx) => Promise<void>) => fn(tx),
  } as unknown as PrismaService;
  const config = { get: () => enabled } as unknown as ConfigService<Env, true>;
  return { service: new DevToolsService(prisma, config), executed };
};

describe('DevToolsService', () => {
  it('refuses every reset when the switch is off', async () => {
    const { service, executed } = make(false);
    await expect(service.reset('customers')).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'dev_tools_disabled' }),
    });
    expect(executed).toEqual([]);
  });

  it('deletes payments before the projects and customers that restrict them', () => {
    for (const scope of ['projects', 'customers'] as const)
      expect(RESET_PLAN[scope][0]).toBe('payments');
  });

  it('reports the rows removed per table', async () => {
    const { service } = make(true);
    await expect(service.reset('conversations')).resolves.toEqual({
      scope: 'conversations',
      deleted: { messages: 3, conversations: 3 },
    });
  });
});
