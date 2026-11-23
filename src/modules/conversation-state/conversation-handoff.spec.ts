import { describe, expect, it } from 'vitest';
import { ConversationState } from '../../generated/prisma/enums.js';
import {
  closeAfterNoShow,
  escalate,
  handBackToBot,
  handoffFor,
  staffTakesOver,
} from './conversation-handoff.js';

describe('conversation handoff', () => {
  it('hands back to the bot with no call reason left over', () => {
    expect(handBackToBot()).toEqual({
      status: 'bot_active',
      staffCallReason: null,
    });
  });

  it('calls staff with the reason', () => {
    expect(escalate('complaint')).toEqual({
      status: 'escalated',
      staffCallReason: 'complaint',
    });
  });

  it('leaves the reason alone when staff take over, so the inbox keeps showing why', () => {
    expect(staffTakesOver()).toEqual({ status: 'staff_handling' });
  });

  it('keeps the reason of a conversation closed after a no-show', () => {
    expect(closeAfterNoShow()).toEqual({
      status: 'closed',
      staffCallReason: 'no_show',
    });
  });

  it('puts a person in charge of exactly the states that wait for one', () => {
    const staffDriven = Object.values(ConversationState).filter(
      (state) => handoffFor(state).status === 'staff_handling',
    );
    expect(staffDriven.sort()).toEqual(['AWAIT_PAYMENT', 'AWAIT_PRICE_OFFER']);
    expect(handoffFor('COLLECTING_INFO')).toEqual(handBackToBot());
  });
});
