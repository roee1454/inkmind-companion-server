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
) => t.prisma.conversation.create({ data: { customerId, ...data } });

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

/** An appointment is always in a project: one of its own unless the test names it. */
export const makeAppointment = async (
  t: TestApp,
  customerId: string,
  data: Partial<Prisma.AppointmentUncheckedCreateInput> = {},
) => {
  const projectId = data.projectId ?? (await makeProject(t, customerId)).id;
  return t.prisma.appointment.create({
    data: {
      customerId,
      startTime: new Date(),
      kind: 'session',
      ...data,
      projectId,
    },
  });
};
