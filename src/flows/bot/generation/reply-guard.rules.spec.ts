import { describe, expect, it } from 'vitest';
import { findOutboundLeak } from './reply.rules.js';
import {
  buildSharedPrompt,
  buildStateBlock,
  buildStaticSystemPrompt,
} from '../prompts/prompts.rules.js';

describe('findOutboundLeak', () => {
  it('lets a normal Hebrew or English reply through', () => {
    expect(
      findOutboundLeak('היי נועה! יש לי מקום ביום ראשון ב-16:00'),
    ).toBeNull();
    expect(findOutboundLeak('Sure! Sunday at 16:00 works for me.')).toBeNull();
  });

  it('holds back replies that expose prompt tags, tool names or the context marker', () => {
    expect(findOutboundLeak('<thinking>הלקוח רוצה תור</thinking> היי')).toBe(
      'xml_tag',
    );
    expect(findOutboundLeak('אני אקרא ל-call_staff עכשיו')).not.toBeNull();
    expect(
      findOutboundLeak('Let me run check_availability first'),
    ).not.toBeNull();
    expect(findOutboundLeak('הקשר מערכת לסבב הנוכחי')).not.toBeNull();
  });
});

describe('prompt split', () => {
  it('the shared prefix does not depend on the state', () => {
    const input = { customInstructions: 'x', studioPoliciesBlock: 'y' };
    expect(buildSharedPrompt(input)).toBe(buildSharedPrompt(input));
    const a = buildStateBlock({ state: 'NEW', isEscalated: false });
    const b = buildStateBlock({ state: 'AWAIT_PAYMENT', isEscalated: false });
    expect(a).not.toBe(b);
    expect(buildSharedPrompt(input)).not.toContain(a);
  });

  it('the one-string prompt is the shared prefix plus the state block', () => {
    const full = buildStaticSystemPrompt({
      state: 'COLLECTING_INFO',
      isEscalated: false,
    });
    expect(full).toContain(
      buildStateBlock({ state: 'COLLECTING_INFO', isEscalated: false }),
    );
    expect(full).toContain(buildSharedPrompt({}).slice(0, 200));
  });
});
