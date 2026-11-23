import { describe, expect, it } from 'vitest';
import { ConversationState } from '../../../generated/prisma/enums.js';
import {
  allowedTools,
  toConversationFacts,
  toolsInState,
  type AppointmentFields,
} from './allowed-tools.js';

const APPOINTMENT_TOOLS = [
  'request_cancel',
  'request_reschedule',
  'flag_earlier_preference',
  'confirm_booking_final',
];

const allowed = (
  appointments: AppointmentFields[],
  state: ConversationState = 'AWAITING_APPOINTMENT',
  escalated = false,
) =>
  allowedTools({ state, facts: toConversationFacts(appointments), escalated });

describe('allowedTools', () => {
  it('removes every appointment tool when the customer has nothing upcoming, whatever the state says', () => {
    for (const state of Object.values(ConversationState))
      for (const tool of APPOINTMENT_TOOLS)
        expect(allowed([], state)).not.toContain(tool);
  });

  it('offers cancelling and rescheduling for a hold, but not bringing it forward or confirming it before the deposit', () => {
    const tools = allowed([
      { status: 'pending', depositAmount: 300, depositPaid: false },
    ]);
    expect(tools).toContain('request_cancel');
    expect(tools).toContain('request_reschedule');
    expect(tools).not.toContain('flag_earlier_preference');
    expect(
      allowed(
        [{ status: 'pending', depositAmount: 300, depositPaid: false }],
        'AWAIT_FINAL_CONFIRMATION',
      ),
    ).not.toContain('confirm_booking_final');
  });

  it('offers confirming a hold only at the final confirmation, once its deposit is settled or none is due', () => {
    const paid: AppointmentFields = {
      status: 'pending',
      depositAmount: 300,
      depositPaid: true,
    };
    expect(allowed([paid], 'AWAIT_FINAL_CONFIRMATION')).toContain(
      'confirm_booking_final',
    );
    expect(
      allowed(
        [{ status: 'pending', depositAmount: 0, depositPaid: false }],
        'AWAIT_FINAL_CONFIRMATION',
      ),
    ).toContain('confirm_booking_final');
    expect(allowed([paid], 'COLLECTING_INFO')).not.toContain(
      'confirm_booking_final',
    );
  });

  it('offers bringing forward only a confirmed appointment', () => {
    const tools = allowed([
      { status: 'confirmed', depositAmount: 300, depositPaid: true },
    ]);
    expect(tools).toContain('flag_earlier_preference');
    expect(tools).not.toContain('confirm_booking_final');
  });

  it('ignores appointments that are neither pending nor confirmed', () => {
    expect(
      toConversationFacts([{ status: 'cancelled' }, { status: 'completed' }])
        .upcoming,
    ).toEqual([]);
  });

  it('keeps only the tools that change nothing once the bot has called staff', () => {
    const confirmed: AppointmentFields = {
      status: 'confirmed',
      depositAmount: 0,
    };
    expect(allowed([confirmed], 'AWAITING_APPOINTMENT', true).sort()).toEqual([
      'answer_faq',
      'check_availability',
      'get_available_slots',
      'resolve_date',
      'send_message',
      'suggest_artists',
    ]);
  });

  it('offers a state only tools that fit its dialogue', () => {
    expect(toolsInState('AWAIT_PAYMENT').sort()).toEqual([
      'answer_faq',
      'call_staff',
      'request_cancel',
      'send_message',
    ]);
    expect(toolsInState('AWAIT_NPS_SCORE')).toContain('record_nps_score');
    expect(toolsInState('NEW')).not.toContain('record_nps_score');
  });
});
