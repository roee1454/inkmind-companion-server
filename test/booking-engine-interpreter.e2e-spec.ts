import { InterpreterService } from '../src/flows/booking-engine/interpret/interpreter.service.js';
import { NOT_UNDERSTOOD } from '../src/flows/booking-engine/interpret/interpretation.rules.js';
import { createTestApp, type TestApp } from './helpers/test-app.js';

/** The interpreter through the AI SDK with a scripted model: its JSON is validated, and a bad answer is "not understood". */
describe('Booking engine interpreter (e2e)', () => {
  let t: TestApp;
  const ctx = { base: '', studioContext: null, calendar: [], now: 'יום שלישי 15.12.2026 10:00', waitingFor: 'nothing open', options: [], request: [], appointments: [], status: [], artists: [], faqs: [], conversation: [], attachments: 0 };

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(() => t.models.reset());
  afterAll(() => t.close());

  it('returns what the model read', async () => {
    t.models.interpretations.push({ ...NOT_UNDERSTOOD, intent: 'propose_slot', confidence: 'high', slotText: 'ראשון ב־15' });
    expect(await t.app.get(InterpreterService).interpret('ראשון ב־15?', ctx)).toMatchObject({
      intent: 'propose_slot',
      slotText: 'ראשון ב־15',
    });
  });

  it('an answer that does not fit the schema is not understood', async () => {
    t.models.interpretations.push({ intent: 'buy_everything' });
    expect(await t.app.get(InterpreterService).interpret('...', ctx)).toEqual(NOT_UNDERSTOOD);
  });
});
