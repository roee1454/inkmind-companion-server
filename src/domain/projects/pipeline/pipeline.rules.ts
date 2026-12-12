import type {
  AppointmentKind,
  LostReason,
  ProjectStage,
} from '../../../generated/prisma/enums.js';
import {
  computeProjectBalance,
  type LedgerAppointment,
  type LedgerPayment,
} from '../ledger/balance.rules.js';
import { computeProjectPositions } from '../stage/position.rules.js';

/** A session or touch-up that has started and still has to be closed with a final price. */
export interface AwaitingClose {
  appointmentId: string;
  kind: AppointmentKind;
  startTime: string;
  /** "Session 3": null for a touch-up, which is not counted among the sessions. */
  sessionNumber: number | null;
}

/** One row of the projects pipeline (the leads board). */
export interface PipelineProject {
  projectId: string;
  title: string;
  stage: ProjectStage;
  stageChangedAt: string | null;
  customerId: string;
  customerName: string | null;
  customerPhone: string;
  source: string | null;
  conversationId: string | null;
  staffId: string | null;
  staffName: string | null;
  quoteMin: number | null;
  quoteMax: number | null;
  /** The next pending/confirmed appointment, if any. */
  nextAppointmentAt: string | null;
  /**
   * The oldest confirmed session or touch-up whose start has passed and that nobody has closed, when the viewer may
   * close it. The next appointment above only looks ahead, so without this an unclosed session drops off the board
   * and its price never reaches the ledger.
   */
  awaitingClose: AwaitingClose | null;
  /** Completed sessions, for "session 2 of ~3" on work in progress. */
  sessionsDone: number;
  /** The artist's estimate, entered with the quote; null when nobody gave one. */
  estimatedSessions: number | null;
  /** Start of the latest completed session: how long the work has been idle between sessions. */
  lastSessionAt: string | null;
  lostReason: LostReason | null;
  lostNote: string | null;
  due: number;
  credit: number;
}

/** Someone who talked to the bot but never asked to book. */
export interface LeadWithoutProject {
  customerId: string;
  name: string | null;
  phone: string;
  source: string | null;
  conversationId: string | null;
  updatedAt: string;
}

export interface PipelineData {
  projects: PipelineProject[];
  leadsWithoutProject: LeadWithoutProject[];
}

export interface PipelineInput {
  projects: {
    id: string;
    customer: string;
    title: string;
    stage: ProjectStage;
    stageChangedAt: string | null;
    primaryStaff: string | null;
    quoteMin: number | null;
    quoteMax: number | null;
    estimatedSessions: number | null;
    lostReason: LostReason | null;
    lostNote: string | null;
  }[];
  customers: {
    id: string;
    name: string | null;
    phone: string;
    source: string | null;
    updatedAt: string;
  }[];
  conversations: {
    id: string;
    customer: string;
    assignedStaff: string | null;
  }[];
  /** Ledger view plus what the pipeline needs to place and permission an appointment. */
  appointments: (LedgerAppointment & {
    project: string;
    staff: string | null;
  })[];
  payments: (LedgerPayment & { project: string })[];
  staffNames: Record<string, string>;
}

export interface PipelineViewer {
  id: string;
  role: string;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const list = groups.get(key(item)) ?? [];
    list.push(item);
    groups.set(key(item), list);
  }
  return groups;
}

/**
 * The leads board: every project with where it stands, who it's with, what's next and what's owed,
 * plus the customers who never asked to book. Artists see projects that are theirs, unassigned, or
 * that have an appointment with them; owners and admins see everything.
 */
export function buildPipeline(
  input: PipelineInput,
  viewer: PipelineViewer,
  now: Date,
): PipelineData {
  const isAdmin = viewer.role === 'owner' || viewer.role === 'admin';
  const customers = new Map(input.customers.map((c) => [c.id, c]));
  const conversationByCustomer = new Map(
    input.conversations.map((c) => [c.customer, c]),
  );
  const appointmentsByProject = groupBy(input.appointments, (a) => a.project);
  const paymentsByProject = groupBy(input.payments, (p) => p.project);
  const nowMs = now.getTime();
  const positions = computeProjectPositions(
    input.appointments.map((a) => ({
      id: a.id,
      projectId: a.project,
      kind: a.kind,
      status: a.status,
      startTime: a.startTime,
    })),
  );

  const projects: PipelineProject[] = [];
  for (const project of input.projects) {
    const customer = customers.get(project.customer);
    if (!customer) continue;
    const appointments = appointmentsByProject.get(project.id) ?? [];
    const visible =
      isAdmin ||
      !project.primaryStaff ||
      project.primaryStaff === viewer.id ||
      appointments.some((a) => a.staff === viewer.id);
    if (!visible) continue;

    const next = appointments
      .filter(
        (a) =>
          (a.status === 'pending' || a.status === 'confirmed') &&
          new Date(a.startTime).getTime() > nowMs,
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime))[0];
    // Same rule as `CloseSessionService`: an artist closes their own sessions and the unassigned ones.
    const awaiting = appointments
      .filter(
        (a) =>
          a.status === 'confirmed' &&
          a.kind !== 'consultation' &&
          new Date(a.startTime).getTime() <= nowMs &&
          (isAdmin || !a.staff || a.staff === viewer.id),
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime))[0];
    const staffId = project.primaryStaff ?? next?.staff ?? null;
    const balance = computeProjectBalance(
      appointments,
      paymentsByProject.get(project.id) ?? [],
    );
    const doneSessions = appointments
      .filter((a) => a.kind === 'session' && a.status === 'completed')
      .sort((a, b) => b.startTime.localeCompare(a.startTime));

    projects.push({
      projectId: project.id,
      title: project.title,
      stage: project.stage,
      stageChangedAt: project.stageChangedAt,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      source: customer.source,
      conversationId: conversationByCustomer.get(customer.id)?.id ?? null,
      staffId,
      staffName: staffId ? (input.staffNames[staffId] ?? null) : null,
      quoteMin: project.quoteMin,
      quoteMax: project.quoteMax,
      nextAppointmentAt: next?.startTime ?? null,
      awaitingClose: awaiting
        ? {
            appointmentId: awaiting.id,
            kind: awaiting.kind,
            startTime: awaiting.startTime,
            sessionNumber: positions.get(awaiting.id)?.sessionNumber ?? null,
          }
        : null,
      sessionsDone: doneSessions.length,
      estimatedSessions: project.estimatedSessions,
      lastSessionAt: doneSessions[0]?.startTime ?? null,
      lostReason: project.lostReason,
      lostNote: project.lostNote,
      due: balance.due,
      credit: balance.credit,
    });
  }
  projects.sort((a, b) =>
    (b.stageChangedAt ?? '').localeCompare(a.stageChangedAt ?? ''),
  );

  const withProject = new Set(input.projects.map((p) => p.customer));
  const leadsWithoutProject: LeadWithoutProject[] = input.customers
    .filter((c) => !withProject.has(c.id))
    .filter((c) => {
      if (isAdmin) return true;
      const assigned = conversationByCustomer.get(c.id)?.assignedStaff ?? null;
      return !assigned || assigned === viewer.id;
    })
    .map((c) => ({
      customerId: c.id,
      name: c.name,
      phone: c.phone,
      source: c.source,
      conversationId: conversationByCustomer.get(c.id)?.id ?? null,
      updatedAt: c.updatedAt,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return { projects, leadsWithoutProject };
}
