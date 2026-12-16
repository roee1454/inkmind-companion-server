import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  AppointmentKind,
  AppointmentStatus,
  LostReason,
  PaymentKind,
  PaymentStatus,
  ProjectStage,
} from '../../generated/prisma/enums.js';

export const projectPositionSchema = z.object({
  /** Which session of the project this is (cancelled and missed ones don't count); null for non-sessions. */
  sessionNumber: z.number().int().nullable(),
  sessionCount: z.number().int(),
  hasConsultation: z.boolean(),
  appointmentCount: z.number().int(),
});

export const projectBalanceSchema = z.object({
  /** Final prices of the project's completed, charged sessions. */
  billed: z.number().int(),
  /** Verified deposits and payments. */
  paid: z.number().int(),
  refunded: z.number().int(),
  /** Still owed by the customer (never negative). */
  due: z.number().int(),
  /** Paid beyond what has been billed so far, typically a deposit for a session still ahead. */
  credit: z.number().int(),
});

const amount = z.number().int().positive().max(1_000_000);

export const pipelineProjectSchema = z.object({
  projectId: z.string(),
  title: z.string(),
  stage: z.enum(ProjectStage),
  stageChangedAt: z.iso.datetime().nullable(),
  customerId: z.string(),
  customerName: z.string().nullable(),
  customerPhone: z.string(),
  source: z.string().nullable(),
  conversationId: z.string().nullable(),
  staffId: z.string().nullable(),
  staffName: z.string().nullable(),
  quoteMin: z.number().int().nullable(),
  quoteMax: z.number().int().nullable(),
  /** The next pending or confirmed appointment, if any. */
  nextAppointmentAt: z.iso.datetime().nullable(),
  /** A started session or touch-up nobody has closed yet, if the viewer may close it. */
  awaitingClose: z
    .object({
      appointmentId: z.string(),
      kind: z.enum(AppointmentKind),
      startTime: z.iso.datetime(),
      /** Null for a touch-up. */
      sessionNumber: z.number().int().nullable(),
    })
    .nullable(),
  /** Completed sessions, for "session 2 of ~3" on work in progress. */
  sessionsDone: z.number().int(),
  /** The artist's estimate, entered with the quote. */
  estimatedSessions: z.number().int().nullable(),
  /** Start of the latest completed session. */
  lastSessionAt: z.iso.datetime().nullable(),
  lostReason: z.enum(LostReason).nullable(),
  lostNote: z.string().nullable(),
  due: z.number().int(),
  credit: z.number().int(),
});

export const pipelineSchema = z.object({
  projects: z.array(pipelineProjectSchema),
  /** Customers who talked to the bot but never asked to book. */
  leadsWithoutProject: z.array(
    z.object({
      customerId: z.string(),
      name: z.string().nullable(),
      phone: z.string(),
      source: z.string().nullable(),
      conversationId: z.string().nullable(),
      updatedAt: z.iso.datetime(),
    }),
  ),
});

export const activeProjectSchema = z.object({
  project: pipelineProjectSchema,
  /** Other open pieces of the same customer. */
  otherOpen: z.number().int(),
});

const timelineEntry = z.object({
  id: z.string(),
  kind: z.enum(AppointmentKind),
  status: z.enum(AppointmentStatus),
  startTime: z.iso.datetime(),
});

/** A customer's file in a project (BC-072): signed links to show it and to save it under its name. */
export const projectFileSchema = z.object({
  url: z.string(),
  downloadUrl: z.string(),
  name: z.string(),
  mime: z.string().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  /** When the customer sent it. */
  receivedAt: z.iso.datetime().nullable(),
  /** For a receipt from the ledger: what it was sent for and where it stands. */
  payment: z
    .object({
      kind: z.enum(PaymentKind),
      status: z.enum(PaymentStatus),
      amount: z.number().int(),
    })
    .nullable(),
});

export const projectFilesSchema = z.object({
  /** The inspiration pictures of the project's requests and appointments, in the order they came. */
  inspiration: z.array(projectFileSchema),
  /** The payment receipts the customer sent for the project. */
  receipts: z.array(projectFileSchema),
});

export const projectDetailsSchema = z.object({
  id: z.string(),
  title: z.string(),
  stage: z.enum(ProjectStage),
  stageChangedAt: z.iso.datetime().nullable(),
  lostReason: z.enum(LostReason).nullable(),
  lostNote: z.string().nullable(),
  quoteMin: z.number().int().nullable(),
  quoteMax: z.number().int().nullable(),
  estimatedSessions: z.number().int().nullable(),
  customer: z.object({
    id: z.string(),
    name: z.string().nullable(),
    phone: z.string(),
  }),
  /** The viewer may edit it (owner or admin, or its own or unassigned artist). */
  canManage: z.boolean(),
  timeline: z.array(
    timelineEntry.extend({ projectPosition: projectPositionSchema.nullable() }),
  ),
  /** The customer's other projects, to move an appointment into. */
  otherProjects: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      stage: z.enum(ProjectStage),
    }),
  ),
  /** The customer's appointments filed under another project, newest first, to attach one here. */
  attachable: z.array(timelineEntry.extend({ projectTitle: z.string() })),
  /** Who the piece is with; the booking form starts from this artist. */
  primaryStaffId: z.string().nullable(),
  /** Appointments moved to another time, newest first. */
  reschedules: z.array(
    z.object({
      appointmentId: z.string(),
      fromStart: z.string(),
      toStart: z.string(),
      actor: z.string(),
      at: z.iso.datetime(),
    }),
  ),
  files: projectFilesSchema,
});

export const openProjectSchema = z.object({
  id: z.string(),
  title: z.string(),
  stage: z.enum(ProjectStage),
});

export const openProjectsQuerySchema = z.object({
  customerId: z.string().min(1),
});

export const markLostSchema = z.object({
  reason: z.enum(LostReason),
  note: z.string().max(1000).optional(),
});

export const updateProjectSchema = z.object({
  title: z.string().trim().min(1, 'יש לתת לפרויקט שם.').max(200).optional(),
  quoteMin: amount.nullable().optional(),
  quoteMax: amount.nullable().optional(),
  estimatedSessions: z.number().int().min(1).max(50).nullable().optional(),
});

export const movedAppointmentSchema = z.object({ projectId: z.string() });

export class PipelineDto extends createZodDto(pipelineSchema) {}
export class ActiveProjectResultDto extends createZodDto(
  z.object({ active: activeProjectSchema.nullable() }),
) {}
export class ProjectDetailsDto extends createZodDto(projectDetailsSchema) {}
export type ProjectFileDto = z.infer<typeof projectFileSchema>;
export type ProjectFilesDto = z.infer<typeof projectFilesSchema>;
export class OpenProjectDto extends createZodDto(openProjectSchema) {}
export class OpenProjectsQueryDto extends createZodDto(
  openProjectsQuerySchema,
) {}
export class MarkLostDto extends createZodDto(markLostSchema) {}
export class UpdateProjectDto extends createZodDto(updateProjectSchema) {}
export class MovedAppointmentDto extends createZodDto(movedAppointmentSchema) {}
