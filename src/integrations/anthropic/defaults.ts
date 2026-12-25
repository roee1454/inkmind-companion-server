/**
 * The models behind the customer bot (flows/booking-engine). The cheap fast model reads a message into a small JSON
 * reading and puts a finished reply into English. The phraser writes the Hebrew the customer reads, which the small
 * model does not do like a person (BC-170), so it is the larger one.
 */
export const INTERPRETER_AI_MODEL = 'claude-haiku-5-5';
export const PHRASER_AI_MODEL = 'claude-sonnet-5-6';
export const TRANSLATOR_AI_MODEL = 'claude-haiku-5-5';
