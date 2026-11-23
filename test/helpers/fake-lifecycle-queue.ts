import {
  lifecycleJobId,
  type LifecycleMessageJob,
} from '../../src/modules/lifecycle/lifecycle-message.queue.js';

/** The lifecycle queue without Redis: keeps the jobs, one per job id, as BullMQ does. */
export class FakeLifecycleQueue {
  jobs: LifecycleMessageJob[] = [];
  private ids = new Set<string>();
  enqueueMessage = async (job: LifecycleMessageJob) => {
    const id = lifecycleJobId(job);
    if (this.ids.has(id)) return;
    this.ids.add(id);
    this.jobs.push(job);
  };
  scheduleTick = async () => undefined;
  createConnection = () => {
    throw new Error('no Redis in tests');
  };
  reset(): void {
    this.jobs = [];
    this.ids.clear();
  }
}
