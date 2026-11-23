import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { CustomerRepository } from '../customers/customer.repository.js';
import { LeadsService } from './leads.service.js';

const ownerActor: AuthUser = {
  id: 'staff-owner',
  role: 'owner',
  email: 'owner@studio.test',
  name: 'Owner',
};

const artistActor: AuthUser = {
  id: 'staff-artist',
  role: 'staff',
  email: 'artist@studio.test',
  name: 'Artist',
};

describe('LeadsService', () => {
  it('shows all leads for admin, default to NEW stage when conversation is absent', async () => {
    const repository = {
      findLeads: vi.fn().mockResolvedValue([
        {
          id: 'cust-1',
          name: 'Customer 1',
          phone: '+972500000001',
          source: 'ig',
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-02'),
          conversation: null,
        },
        {
          id: 'cust-2',
          name: 'Customer 2',
          phone: '+972500000002',
          source: null,
          createdAt: new Date('2026-01-01'),
          updatedAt: new Date('2026-01-02'),
          conversation: {
            id: 'conv-2',
            state: 'WANTS_TO_BOOK',
            assignedStaffId: 'staff-other',
          },
        },
      ]),
    };

    const service = new LeadsService(repository as unknown as CustomerRepository);
    const result = await service.list(ownerActor);

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({
      id: 'cust-1',
      stage: 'NEW',
      conversationId: null,
    });
    expect(result[1]).toMatchObject({
      id: 'cust-2',
      stage: 'WANTS_TO_BOOK',
      conversationId: 'conv-2',
    });
  });

  it('filters leads for staff to only assigned and unassigned leads', async () => {
    const repository = {
      findLeads: vi.fn().mockResolvedValue([
        {
          id: 'cust-mine',
          name: 'Mine',
          phone: '+972500000001',
          source: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          conversation: {
            id: 'conv-1',
            state: 'NEW',
            assignedStaffId: 'staff-artist',
          },
        },
        {
          id: 'cust-unassigned',
          name: 'Unassigned',
          phone: '+972500000002',
          source: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          conversation: null,
        },
        {
          id: 'cust-theirs',
          name: 'Theirs',
          phone: '+972500000003',
          source: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          conversation: {
            id: 'conv-3',
            state: 'NEW',
            assignedStaffId: 'staff-other',
          },
        },
      ]),
    };

    const service = new LeadsService(repository as unknown as CustomerRepository);
    const result = await service.list(artistActor);

    expect(result.map((l) => l.id)).toEqual(['cust-mine', 'cust-unassigned']);
  });
});
