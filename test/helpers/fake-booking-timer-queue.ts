import type { TimerJob } from '../../src/flows/booking-engine/timers/timer.rules.js';

/** Stands in for the booking engine's BullMQ queue: keeps the jobs so a test can fire them. */
export class FakeBookingTimerQueue {
  jobs: TimerJob[] = [];
  schedule = async (job: TimerJob) => {
    this.jobs.push(job);
  };
  createConnection = () => {
    throw new Error('no Redis in tests');
  };
  /** The jobs of one event, in the order they were set. */
  of(event: string): TimerJob[] {
    return this.jobs.filter((j) => j.event === event);
  }
  reset(): void {
    this.jobs = [];
  }
}
