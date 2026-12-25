import { asc, sql } from 'drizzle-orm';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { GenericContainer, Wait } from 'testcontainers';
import { z } from 'zod';
import type { LlmProvider } from '../src/ai/types.js';
import { createEmbeddings, createLlm } from '../src/core/core.module.js';
import { createDatabase, runMigrations } from '../src/core/database.js';
import { parseEnv } from '../src/core/env.js';
import { pullRequests, repositories, reviewComments, reviews } from '../src/core/schema.js';
import type { EventBus } from '../src/events/event-bus.js';
import type { GitHubClient } from '../src/github/github-client.js';
import { IndexService } from '../src/indexing/index.service.js';
import { ReviewRunner } from '../src/reviews/review-runner.js';
import { LocalGitHub } from './local-github.js';
import { type CaseResult, casesSchema } from './results.js';

// Reviews real changes that are known to have introduced a bug, and saves what was found.
// Without --paid it only counts what would be sent, which is free.
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const paid = process.argv.includes('--paid');
const only = process.argv.find((arg) => arg.startsWith('--only='))?.slice('--only='.length);
const output = file('./results/latest.json');

const env = parseEnv(process.env);
if (paid && env.LLM_PROVIDER === 'fake') throw new Error('Set LLM_PROVIDER=claude first.');
let sentCharacters = 0;
const counter: LlmProvider = {
  model: 'dry-run',
  async complete<T>(request: { system: string; user: string; schema: z.ZodType<T> }) {
    sentCharacters += request.system.length + request.user.length;
    return { value: request.schema.parse({ comments: [] }), tokensIn: 0, tokensOut: 0 };
  },
};
const llm = paid ? createLlm(env) : counter;
const embeddings = createEmbeddings(env);
const events = { publish: async () => {} } as unknown as EventBus;

const cases = casesSchema.parse(JSON.parse(await readFile(file('./cases.json'), 'utf8'))).filter((item) => !only || item.id === only);
await using postgres = await new GenericContainer('pgvector/pgvector:pg16')
  .withEnvironment({ POSTGRES_PASSWORD: 'eval' })
  .withExposedPorts(5432)
  .withWaitStrategy(Wait.forLogMessage(/ready to accept connections/, 2))
  .start();
const db = createDatabase(`postgresql://postgres:eval@${postgres.getHost()}:${postgres.getMappedPort(5432)}/postgres`);
const results: CaseResult[] = [];
try {
  await runMigrations(db);
  // Filling this index is slow, and an exact search is fast enough for a few thousand rows.
  await db.execute(sql`drop index ix_code_chunks_embedding_hnsw`);

  for (const item of cases) {
    const github = await LocalGitHub.prepare(file('../node_modules/.cache/eval'), item.id, item.repository, item.base_sha, item.head_sha);
    const bugLine = (await github.getFile(null, item.bug.path, item.head_sha)).split('\n').findIndex((line) => line.includes(item.bug.code)) + 1;
    if (bugLine === 0) throw new Error(`${item.id}: the buggy code was not found in ${item.bug.path}`);

    const [owner = '', name = ''] = item.repository.split('/');
    const [repository] = await db.insert(repositories).values({ githubInstallationId: 1, owner, name, defaultBranch: 'main' }).returning();
    await new IndexService(db, embeddings, github as unknown as GitHubClient, events, () => github.cloneUrl).run({ repositoryId: repository!.id, full: false });
    const [pull] = await db
      .insert(pullRequests)
      .values({ repositoryId: repository!.id, number: 1, headSha: item.head_sha, baseSha: item.base_sha, title: item.id, author: 'eval' })
      .returning();
    const [review] = await db.insert(reviews).values({ pullRequestId: pull!.id, headSha: item.head_sha, model: llm.model }).returning();

    const result: CaseResult = { id: item.id, bug_line: bugLine, summary: null, tokens_in: 0, tokens_out: 0, error: null, findings: [] };
    try {
      await new ReviewRunner(db, github, embeddings, llm, events).run({ reviewId: review!.id });
      const [done] = await db.select().from(reviews).where(sql`${reviews.id} = ${review!.id}`);
      const comments = await db.select().from(reviewComments).where(sql`${reviewComments.reviewId} = ${review!.id}`).orderBy(asc(reviewComments.id));
      Object.assign(result, { summary: done!.summary, tokens_in: done!.tokensIn, tokens_out: done!.tokensOut });
      result.findings = comments.map((c) => ({
        path: c.filePath, line: c.line, side: c.side, severity: c.severity, body: c.body, verdict: null, reason: null,
      }));
    } catch (error) {
      // A failed review is a result too, and the other cases are already paid for.
      result.error = error instanceof Error ? error.message : String(error);
    }
    results.push(result);
    // Saved after every case, so a crash never loses a paid review.
    if (paid) await writeFile(output, `${JSON.stringify({ model: llm.model, cases: results }, null, 2)}\n`);
    console.log(`${item.id}: ${result.error ?? result.summary}`);
  }
} finally {
  await db.$client.end();
}
if (paid) console.log(`Saved to ${output}. Give every finding a verdict, then run eval:report.`);
else console.log(`${sentCharacters} characters would be sent, roughly ${Math.round(sentCharacters / 3)} input tokens.`);
