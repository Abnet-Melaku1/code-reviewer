import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

export const INDEX_QUEUE = 'index-repository';
export const REVIEW_QUEUE = 'review-pull-request';

export interface IndexJob {
  repositoryId: number;
  /** Re-embed every file, not only the changed ones. */
  full: boolean;
}
export interface ReviewJob {
  reviewId: number;
}

const retry = { attempts: 3, backoff: { type: 'exponential', delay: 5_000 }, removeOnComplete: true, removeOnFail: true };

/** BullMQ blocks on its connection, so it must not give up on a command while Redis restarts. */
export const createQueueConnection = (url: string) => new Redis(url, { maxRetriesPerRequest: null });

export class JobQueues {
  private readonly index: Queue<IndexJob>;
  private readonly review: Queue<ReviewJob>;

  constructor(private readonly connection: Redis) {
    this.index = new Queue(INDEX_QUEUE, { connection, defaultJobOptions: retry });
    this.review = new Queue(REVIEW_QUEUE, { connection, defaultJobOptions: retry });
  }

  async enqueueIndex(job: IndexJob): Promise<void> {
    await this.index.add('index', job);
  }

  /** The job id makes a double click or a repeated webhook a no-op while the review is pending. */
  async enqueueReview(job: ReviewJob): Promise<void> {
    await this.review.add('review', job, { jobId: `review-${job.reviewId}` });
  }

  async close(): Promise<void> {
    await Promise.all([this.index.close(), this.review.close()]);
    this.connection.disconnect();
  }
}
