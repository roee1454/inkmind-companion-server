import type { Prisma } from '../../src/generated/prisma/client.js';
import type { TestApp } from './test-app.js';

let sequence = 0;
const next = () => ++sequence;

/** Small row builders for tests that need data the API does not create yet. */
export const makeCustomer = (
  t: TestApp,
  data: Partial<Prisma.CustomerUncheckedCreateInput> = {},
) =>
  t.prisma.customer.create({
    data: { phone: `+97250${String(1000000 + next()).slice(1)}`, ...data },
  });

export const makeConversation = (
  t: TestApp,
  customerId: string,
  data: Partial<Prisma.ConversationUncheckedCreateInput> = {},
) =>
  t.prisma.conversation.create({
    data: {
      customerId,
      // The customer wrote an hour ago; pass `null` for one who never did.
      whatsappWindowExpiresAt: new Date(Date.now() + 23 * 3_600_000),
      ...data,
    },
  });

export const makeMessage = (
  t: TestApp,
  conversationId: string,
  data: Partial<Prisma.MessageUncheckedCreateInput> = {},
) =>
  t.prisma.message.create({
    data: {
      conversationId,
      whatsappMessageId: `wamid.${next()}`,
      direction: 'inbound',
      senderType: 'customer',
      type: 'text',
      body: 'שלום',
      timestamp: new Date(),
      ...data,
    },
  });

export const makeProject = (
  t: TestApp,
  customerId: string,
  data: Partial<Prisma.ProjectUncheckedCreateInput> = {},
) => t.prisma.project.create({ data: { customerId, ...data } });

export const makeAppointment = (
  t: TestApp,
  customerId: string,
  data: Partial<Prisma.AppointmentUncheckedCreateInput> = {},
) =>
  t.prisma.appointment.create({
    data: { customerId, startTime: new Date(), ...data },
  });
