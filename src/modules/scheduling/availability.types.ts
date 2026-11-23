export interface AvailabilityCheckResult {
  available: boolean;
  isException?: boolean;
  reason:
    | 'available'
    | 'outside_working_hours'
    | 'slot_taken'
    | 'no_working_hours_configured'
    | 'invalid_staff_id'
    | 'date_in_past'
    | 'studio_closed';
  suggestedPhrasing?: string;
  alternativeSlots?: string[];
}

/** Why a slot cannot be booked at all, whatever the artist's hours are. */
export type SlotRejection =
  'date_in_past' | 'studio_closed' | 'invalid_staff_id';

export interface ScheduleEntry {
  date: string;
  timeSlot: string;
  durationHours: number;
  status: string;
}

export interface AvailableDaySlots {
  date: string;
  dayOfWeek: string;
  availableSlots: string[];
  recommendedSlots: string[];
  summaryHebrew: string;
  isEntireDayFree?: boolean;
  workingHoursRange?: string;
}

export interface AvailableSlotsResult {
  artistName: string;
  durationHours: number;
  availableDays: AvailableDaySlots[];
  readyToUseProposal: string;
  totalSlotsFound: number;
  bookedAppointments: ScheduleEntry[];
  workingHours: Array<{ day: string; startTime: string; endTime: string }>;
}
