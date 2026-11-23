import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import type {
  AppointmentKind,
  AppointmentStatus,
  ProjectStage,
} from '../../generated/prisma/enums.js';

/**
 * The project funnel stage (docs/architecture.md). A project's stage is derived from its own
 * milestones and its appointments, never picked by hand, so it can't drift from what happened.
 * Ported from `pb_hooks/lib/project-stage.js`.
 */
export interface ProjectMilestones {
  lostAt: Date | null;
  completedAt: Date | null;
  quoteSentAt: Date | null;
}

export interface StageAppointment {
  kind: AppointmentKind | null;
  status: AppointmentStatus;
}

/**
 * The stage for a project's milestones and its appointments' { kind, status }. Checked in order,
 * the first match wins. Touch-ups never move the stage, and cancelled or no-show appointments don't
 * count, so cancelling a session moves the project back.
 */
export function deriveProjectStage(
  project: ProjectMilestones,
  appointments: StageAppointment[],
): ProjectStage {
  if (project.lostAt) return 'lost';
  if (project.completedAt) return 'completed';
  const has = (kind: AppointmentKind, statuses: AppointmentStatus[]) =>
    appointments.some((a) => a.kind === kind && statuses.includes(a.status));
  if (has('session', ['completed'])) return 'in_progress';
  if (has('session', ['confirmed'])) return 'booked';
  if (project.quoteSentAt) return 'quoted';
  if (has('consultation', ['completed'])) return 'consultation_done';
  if (has('consultation', ACTIVE_APPOINTMENT_STATUSES))
    return 'consultation_scheduled';
  return 'inquiry';
}
