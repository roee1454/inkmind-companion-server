/**
 * The models behind the customer bot (flows/booking-engine). The interpreter reads one message into a small JSON
 * reading, and the translator puts a finished Hebrew reply into English: both on the cheap fast Claude model.
 */
export const INTERPRETER_AI_MODEL = 'claude-haiku-5-5';
export const TRANSLATOR_AI_MODEL = 'claude-haiku-5-5';
/** The phraser words replies from facts the engine gives it. On Google's Gemini, the owner's choice (BC-182). */
export const PHRASER_AI_MODEL = 'gemini-4-hydrogen';
/** Hydrogen takes low, medium, high or xhigh, and thinks at high when it is not told. */
export const PHRASER_THINKING = 'low';
