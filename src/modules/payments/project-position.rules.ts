import type {
  AppointmentKind,
  AppointmentStatus,
} from '../../generated/prisma/enums.js';

export interface ProjectAppointmentRef {
  id: string;
  projectId: string | null;
  kind: AppointmentKind;
  status: AppointmentStatus;
  startTime: string;
}

export interface ProjectPosition {
  sessionNumber: number | null;
  sessionCount: number;
  hasConsultation: boolean;
  appointmentCount: number;
}

const NOT_HAPPENING: AppointmentStatus[] = ['cancelled', 'no_show'];

/**
 * Where each appointment sits inside its project: "session 2 of 3", "follows a consultation".
 * Cancelled and no-show appointments are listed in the project but don't count as sessions, so a
 * rebooked session keeps its number.
 */
export function computeProjectPositions(
  appointments: ProjectAppointmentRef[],
): Map<string, ProjectPosition> {
  const byProject = new Map<string, ProjectAppointmentRef[]>();
  for (const appointment of appointments) {
    if (!appointment.projectId) continue;
    const group = byProject.get(appointment.projectId) ?? [];
    group.push(appointment);
    byProject.set(appointment.projectId, group);
  }

  const positions = new Map<string, ProjectPosition>();
  for (const group of byProject.values()) {
    const ordered = [...group].sort((a, b) =>
      a.startTime.localeCompare(b.startTime),
    );
    const sessions = ordered.filter(
      (a) => a.kind === 'session' && !NOT_HAPPENING.includes(a.status),
    );
    const hasConsultation = ordered.some(
      (a) => a.kind === 'consultation' && !NOT_HAPPENING.includes(a.status),
    );
    for (const appointment of ordered) {
      const index = sessions.findIndex((s) => s.id === appointment.id);
      positions.set(appointment.id, {
        sessionNumber: index === -1 ? null : index + 1,
        sessionCount: sessions.length,
        hasConsultation,
        appointmentCount: ordered.length,
      });
    }
  }
  return positions;
}
