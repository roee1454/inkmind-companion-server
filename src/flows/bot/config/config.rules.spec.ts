import { describe, expect, it } from 'vitest';
import {
  formatCancellationSummaryHebrew,
  formatStudioPoliciesForPrompt,
  type StudioAgentRuntimeConfig,
} from './config.rules.js';
import { STUDIO_LOCATION_TEXT } from '../../../domain/whatsapp/customer-text.rules.js';

const config: StudioAgentRuntimeConfig = {
  studio: { name: 'INKMIND', timezone: 'Asia/Jerusalem', currency: 'ILS' },
  healthDeclaration: {
    formUrl: null,
    validityMonths: 6,
    validitySummaryHebrew: 'תקף לחצי שנה',
  },
  cancellation: { cutoffHours: 48, summaryHebrew: 'סיכום ביטולים' },
  deposit: { required: true, defaultAmount: 100, paymentInstructions: null },
  reviewLink: null,
  ironRules: { customInstructions: null },
  aiEngine: { enabled: true, maxTokens: null, model: 'claude-sonnet-5-5' },
};

describe('formatStudioPoliciesForPrompt', () => {
  it('gives the bot the studio address and tells it to answer an address question directly', () => {
    const block = formatStudioPoliciesForPrompt(config);
    expect(block).toContain(STUDIO_LOCATION_TEXT);
    expect(block).toContain('ענה ישירות');
  });
});

describe('formatCancellationSummaryHebrew', () => {
  it('keeps the self-cancel cutoff apart from the deposit rule', () => {
    const summary = formatCancellationSummaryHebrew(48);
    expect(summary).toContain('את התור עצמו הלקוח יכול לבטל מולך עד 48 שעות');
    expect(summary).toContain('זה נוגע לתור בלבד');
  });
});
