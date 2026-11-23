import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { Customer } from '../../generated/prisma/client.js';
import { CustomersService } from './customers.service.js';
import type { CustomerRepository } from './customer.repository.js';
import type { CustomerLifecycleService } from './customer-lifecycle.service.js';
import type { EventsService } from '../../infra/events/events.service.js';

const adminActor: AuthUser = {
  id: 'staff-1',
  role: 'owner',
  email: 'owner@inkmind.io',
  name: 'Owner',
};

const artistActor: AuthUser = {
  id: 'staff-2',
  role: 'staff',
  email: 'artist@inkmind.io',
  name: 'Artist',
};

const mockCustomer: Customer = {
  id: 'cust-1',
  phone: '+972528114746',
  name: 'רועי כהן',
  email: 'roee@example.com',
  source: 'instagram',
  notes: null,
  isVip: false,
  whatsappChatId: null,
  healthDeclarationSigned: true,
  healthDeclarationDate: new Date('2026-01-01T10:00:00Z'),
  healthDeclarationUrl: null,
  allergies: null,
  medicalNotes: null,
  healthDeclarationAnswers: null,
  createdAt: new Date('2026-01-01T10:00:00Z'),
  updatedAt: new Date('2026-01-02T10:00:00Z'),
};

describe('CustomersService', () => {
  let service: CustomersService;
  let repository: {
    findRecentPage: ReturnType<typeof vi.fn>;
    findAllMatching: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let lifecycle: {
    loadFor: ReturnType<typeof vi.fn>;
  };
  let events: {
    emit: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    repository = {
      findRecentPage: vi.fn(),
      findAllMatching: vi.fn(),
      findById: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    };
    lifecycle = {
      loadFor: vi.fn().mockResolvedValue(new Map([['cust-1', 'client']])),
    };
    events = {
      emit: vi.fn(),
    };

    service = new CustomersService(
      repository as unknown as CustomerRepository,
      lifecycle as unknown as CustomerLifecycleService,
      events as unknown as EventsService,
    );
  });

  describe('get', () => {
    it('returns the mapped DTO when customer is found', async () => {
      repository.findById.mockResolvedValue(mockCustomer);

      const result = await service.get('cust-1', adminActor);

      expect(repository.findById).toHaveBeenCalledWith('cust-1', {});
      expect(result.id).toBe('cust-1');
      expect(result.name).toBe('רועי כהן');
      expect(result.lifecycle).toBe('client');
    });

    it('scopes artist visibility by artist appointments or conversations', async () => {
      repository.findById.mockResolvedValue(mockCustomer);

      await service.get('cust-1', artistActor);

      expect(repository.findById).toHaveBeenCalledWith('cust-1', {
        OR: [
          { conversation: { assignedStaffId: 'staff-2' } },
          { appointments: { some: { staffId: 'staff-2' } } },
        ],
      });
    });

    it('throws 404 when customer does not exist', async () => {
      repository.findById.mockResolvedValue(null);

      await expect(service.get('non-existent', adminActor)).rejects.toMatchObject({
        status: 404,
        response: { code: 'customer_not_found' },
      });
    });
  });

  describe('create', () => {
    it('canonicalizes phone, calls repository create, and emits customer.updated', async () => {
      repository.create.mockResolvedValue(mockCustomer);

      const result = await service.create({
        phone: '052-811-4746',
        name: 'רועי כהן',
      });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          phone: '+972528114746',
          name: 'רועי כהן',
        }),
      );
      expect(events.emit).toHaveBeenCalledWith({
        type: 'customer.updated',
        customerId: 'cust-1',
      });
      expect(result.id).toBe('cust-1');
    });
  });

  describe('update', () => {
    it('checks customer visibility and emits customer.updated after updating', async () => {
      repository.findById.mockResolvedValue(mockCustomer);
      repository.update.mockResolvedValue({
        ...mockCustomer,
        name: 'רועי לוי',
      });

      const result = await service.update(
        'cust-1',
        { name: 'רועי לוי' },
        adminActor,
      );

      expect(repository.findById).toHaveBeenCalledWith('cust-1', {});
      expect(repository.update).toHaveBeenCalledWith('cust-1', {
        name: 'רועי לוי',
      });
      expect(events.emit).toHaveBeenCalledWith({
        type: 'customer.updated',
        customerId: 'cust-1',
      });
      expect(result.name).toBe('רועי לוי');
    });
  });

  describe('list', () => {
    it('uses keyset pagination when sort is recent and no search query is provided', async () => {
      repository.findRecentPage.mockResolvedValue([mockCustomer]);

      const result = await service.list(
        { sort: 'recent', limit: 10 },
        adminActor,
      );

      expect(repository.findRecentPage).toHaveBeenCalledWith(
        { AND: [{}, {}] },
        10,
        null,
      );
      expect(result.items).toHaveLength(1);
      expect(result.nextCursor).toBeNull();
    });

    it('rejects an invalid cursor with 400', async () => {
      await expect(
        service.list(
          { sort: 'recent', limit: 10, cursor: 'invalid-base64' },
          adminActor,
        ),
      ).rejects.toMatchObject({
        status: 400,
        response: { code: 'invalid_cursor' },
      });
    });

    it('uses in-memory search and offset pagination when query is provided', async () => {
      repository.findAllMatching.mockResolvedValue([mockCustomer]);

      const result = await service.list(
        { sort: 'recent', limit: 10, q: 'רועי' },
        adminActor,
      );

      expect(repository.findAllMatching).toHaveBeenCalledWith({
        AND: [{}, {}],
      });
      expect(result.items).toHaveLength(1);
      expect(result.nextCursor).toBeNull();
    });
  });
});
