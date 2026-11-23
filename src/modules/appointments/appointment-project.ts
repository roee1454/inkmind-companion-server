import { domainError } from '../../platform/common/errors/domain-error.js';
import type { AppointmentKind } from '../../generated/prisma/enums.js';
import type { Tx } from '../../platform/prisma/prisma.service.js';

export interface ProjectSeed {
  customerId: string;
  staffId: string | null;
  tattooDescription: string | null;
  kind: AppointmentKind;
  priceMin: number | null;
  priceMax: number | null;
}

const positive = (value: number | null): number | null =>
  value && value > 0 ? value : null;

async function newProjectFor(tx: Tx, seed: ProjectSeed): Promise<string> {
  const project = await tx.project.create({
    data: {
      customerId: seed.customerId,
      title:
        seed.tattooDescription?.slice(0, 200) ||
        (seed.kind === 'consultation' ? 'פגישת ייעוץ' : 'קעקוע'),
      primaryStaffId: seed.staffId,
      quoteMin: positive(seed.priceMin),
      quoteMax: positive(seed.priceMax),
      stageChangedAt: new Date(),
    },
  });
  return project.id;
}

/**
 * Every appointment belongs to a project of its customer (ported from `pb_hooks/lib/projects.js`).
 * - No project given: a new one is created (the default for a first booking).
 * - A project of another customer on create: rejected, that's a caller bug.
 * - The customer changed on update: the project follows if this was its only appointment;
 *   otherwise the appointment moves to a new project of the new customer.
 * `original` is null for a new appointment; `appointmentId` is the one being updated.
 */
export async function ensureProject(
  tx: Tx,
  seed: ProjectSeed & { projectId: string | null },
  original: { customerId: string; projectId: string | null } | null,
  appointmentId: string | null,
): Promise<string> {
  if (!seed.projectId) return newProjectFor(tx, seed);

  const project = await tx.project.findUnique({
    where: { id: seed.projectId },
  });
  if (!project) throw domainError(404, 'project_not_found', 'הפרויקט לא נמצא.');

  if (project.customerId === seed.customerId) {
    const min = positive(seed.priceMin);
    const max = positive(seed.priceMax);
    if (!project.quoteMin && !project.quoteMax && (min || max))
      await tx.project.update({
        where: { id: project.id },
        data: { quoteMin: min ?? undefined, quoteMax: max ?? undefined },
      });
    return project.id;
  }

  const customerChanged =
    original !== null && original.customerId !== seed.customerId;
  const projectUnchanged = original?.projectId === seed.projectId;
  if (!customerChanged || !projectUnchanged)
    throw domainError(
      400,
      'project_customer_mismatch',
      'הפרויקט שנבחר שייך ללקוח אחר. יש לבחור את הלקוח של הפרויקט או ליצור תור ללא פרויקט.',
    );

  const siblings = await tx.appointment.count({
    where: { projectId: project.id, id: { not: appointmentId ?? undefined } },
  });
  if (siblings === 0) {
    await tx.project.update({
      where: { id: project.id },
      data: { customerId: seed.customerId },
    });
    return project.id;
  }
  return newProjectFor(tx, seed);
}
