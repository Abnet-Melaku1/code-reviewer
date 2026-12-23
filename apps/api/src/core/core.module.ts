import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ClaudeLlm } from '../ai/claude.js';
import { FakeEmbeddings, FakeLlm } from '../ai/fake.js';
import type { EmbeddingsProvider, LlmProvider } from '../ai/types.js';
import { VoyageEmbeddings } from '../ai/voyage.js';
import { EventBus } from '../events/event-bus.js';
import { GitHubClient } from '../github/github-client.js';
import { createDatabase, type Database } from './database.js';
import { type Env, parseEnv } from './env.js';
import { createQueueConnection, JobQueues } from './queues.js';
import { DATABASE, ENV, REDIS } from './tokens.js';

export function createEmbeddings(env: Env): EmbeddingsProvider {
  if (env.EMBEDDINGS_PROVIDER === 'voyage') return new VoyageEmbeddings(env.VOYAGE_API_KEY ?? '', env.EMBEDDINGS_MODEL);
  return new FakeEmbeddings();
}

export function createLlm(env: Env): LlmProvider {
  if (env.LLM_PROVIDER === 'fake') return new FakeLlm();
  // Without a key, the SDK looks for a sign-in made with `ant auth login`.
  return new ClaudeLlm(env.LLM_MODEL, env.ANTHROPIC_API_KEY ? { apiKey: env.ANTHROPIC_API_KEY } : {});
}

@Global()
@Module({
  providers: [
    { provide: ENV, useFactory: () => parseEnv(process.env) },
    { provide: DATABASE, inject: [ENV], useFactory: (env: Env) => createDatabase(env.DATABASE_URL) },
    { provide: REDIS, inject: [ENV], useFactory: (env: Env) => new Redis(env.REDIS_URL) },
    { provide: EventBus, inject: [REDIS], useFactory: (redis: Redis) => new EventBus(redis) },
    { provide: JobQueues, inject: [ENV], useFactory: (env: Env) => new JobQueues(createQueueConnection(env.REDIS_URL)) },
    { provide: GitHubClient, inject: [ENV], useFactory: (env: Env) => new GitHubClient(env.GITHUB_APP_ID, env.GITHUB_PRIVATE_KEY) },
  ],
  exports: [ENV, DATABASE, REDIS, EventBus, JobQueues, GitHubClient],
})
export class CoreModule implements OnApplicationShutdown {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(JobQueues) private readonly queues: JobQueues,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.queues.close();
    this.redis.disconnect();
    await this.db.$client.end();
  }
}
