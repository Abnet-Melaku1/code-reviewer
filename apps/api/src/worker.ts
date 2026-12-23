import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { type Job, Worker } from 'bullmq';
import { CoreModule, createEmbeddings, createLlm } from './core/core.module.js';
import type { Database } from './core/database.js';
import type { Env } from './core/env.js';
import { createQueueConnection, INDEX_QUEUE, type IndexJob, REVIEW_QUEUE, type ReviewJob } from './core/queues.js';
import { DATABASE, ENV } from './core/tokens.js';
import { EventBus } from './events/event-bus.js';
import { GitHubClient } from './github/github-client.js';
import { IndexService } from './indexing/index.service.js';
import { ReviewRunner } from './reviews/review-runner.js';

const app = await NestFactory.createApplicationContext(CoreModule);
const env = app.get<Env>(ENV);
const db = app.get<Database>(DATABASE);
const events = app.get(EventBus);
const github = app.get(GitHubClient);
const embeddings = createEmbeddings(env);
const indexer = new IndexService(db, embeddings, github, events);
const reviewer = new ReviewRunner(db, github, embeddings, createLlm(env), events);

const connection = createQueueConnection(env.REDIS_URL);
const workers = [
  // One at a time: two runs for the same repository would write the same files.
  startWorker<IndexJob>(INDEX_QUEUE, 1, indexer),
  startWorker<ReviewJob>(REVIEW_QUEUE, 3, reviewer),
];
console.log('Worker is ready.');

function startWorker<T>(queue: string, concurrency: number, service: { run(job: T): Promise<void>; markFailed(job: T): Promise<void> }): Worker<T> {
  const worker = new Worker<T>(queue, (job: Job<T>) => service.run(job.data), { connection, concurrency });
  worker.on('error', (error) => console.error(`${queue}: ${error.message}`));
  worker.on('failed', (job, error) => {
    console.error(`${queue} attempt failed`, { data: job?.data, attempt: job?.attemptsMade, error });
    // Earlier attempts are retried, so only the last one is reported as a failure.
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      service.markFailed(job.data).catch((cause: unknown) => console.error(`${queue}: could not record the failure`, cause));
    }
  });
  return worker;
}

async function shutdown(): Promise<void> {
  await Promise.all(workers.map((worker) => worker.close())); // waits for running jobs
  connection.disconnect();
  await app.close();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
