/**
 * The models behind the customer bot (flows/booking-engine). Both are the cheap fast model: the interpreter
 * reads one message into a small JSON reading, and the phraser words replies from facts the engine gives it.
 */
export const INTERPRETER_AI_MODEL = 'claude-haiku-5-5';
export const PHRASER_AI_MODEL = 'claude-haiku-5-5';
/** More effort than the other calls (low): in the owner's blind test of the bot's Hebrew it was picked most (BC-170). */
export const PHRASER_EFFORT = 'medium';
