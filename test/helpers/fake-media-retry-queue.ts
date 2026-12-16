import type { MediaRetryJob } from '../../src/flows/whatsapp-webhook/media/media-retry.queue.js';

/** Stands in for the media retry queue (BC-071): keeps the jobs so a test can run them. */
export class FakeMediaRetryQueue {
  jobs: MediaRetryJob[] = [];
  enqueue = async (job: MediaRetryJob) => {
    this.jobs.push(job);
  };
  createConnection = () => {
    throw new Error('no Redis in tests');
  };
  reset(): void {
    this.jobs = [];
  }
}
