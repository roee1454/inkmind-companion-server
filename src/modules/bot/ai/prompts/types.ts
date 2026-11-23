import type {
  AppointmentKind,
  ConversationState,
} from '../../../../generated/prisma/enums.js';
import type { ProjectPromptContext } from './project-context.js';

export const CALL_STAFF_REASONS = [
  'price_offering',
  'receipt_verification',
  'slot_conflict',
  'artist_assignment',
  'reschedule_request',
  'cancel_request',
  'complaint',
  'unhandled_query',
  'consultation_alert',
  'security_alert',
  'touch_up_request',
] as const;
export type CallStaffReason = (typeof CALL_STAFF_REASONS)[number];

export interface BuildStaticSystemPromptInput {
  state: ConversationState;
  customInstructions?: string;
  /** Who piercing enquiries are sent to (Settings.piercingReferral). */
  piercingReferral: string;
  studioPoliciesBlock?: string;
}

export interface ActiveAppointmentPromptSummary {
  id: string;
  date: string;
  timeSlot: string;
  kind: AppointmentKind;
  artistName?: string | null;
  status?: string;
  tattooDescription?: string | null;
}

export interface ReturningCustomerInfo {
  pastAppointmentsCount: number;
  lastArtistName?: string | null;
  lastTattooDescription?: string | null;
}

export interface BuildDynamicSystemPromptInput {
  bookingDate?: string | null;
  bookingTime?: string | null;
  activeAppointments?: ActiveAppointmentPromptSummary[];
  tattooInfo?: Record<string, unknown> | null;
  customerName?: string | null;
  returningCustomerInfo?: ReturningCustomerInfo | null;
  healthDeclarationSigned?: boolean;
  healthDeclarationDate?: string | null;
  healthDeclarationValidityMonths?: number;
  healthDeclarationFormUrl?: string | null;
  activeStaffInstruction?: string | null;
  /** The project the conversation is about (prompts/project-context.ts); null when there's none. */
  projectContext?: ProjectPromptContext | null;
  /** Injectable for tests; defaults to the current time. */
  now?: Date;
}
