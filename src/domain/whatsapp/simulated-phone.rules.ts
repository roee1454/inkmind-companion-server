/**
 * Numbers the simulation endpoint plays customers with. `+999` is not an assigned country code, so no real
 * WhatsApp account can ever have one: a send to such a number is skipped, never handed to Meta.
 */
const SIMULATED_PHONE = /^\+?999\d{6,10}$/;

export function isSimulatedPhone(phone: string): boolean {
  return SIMULATED_PHONE.test(phone.trim());
}

/** Ids of messages and media made by the simulation (`sim.` plus a uuid); Meta never knows them. */
export const SIMULATED_ID_PREFIX = 'sim.';

export function isSimulatedId(id: string): boolean {
  return id.startsWith(SIMULATED_ID_PREFIX);
}
