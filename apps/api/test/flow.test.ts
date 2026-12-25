import 'reflect-metadata';
import type { Review, ReviewComment } from '@codereviewer/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GenericContainer, type StartedTestContainer, Wait } from 'testcontainers';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { FakeEmbeddings } from '../src/ai/fake.js';
import type { LlmProvider } from '../src/ai/types.js';
import { AppModule } from '../src/app.module.js';
import { type Database, runMigrations } from '../src/core/database.js';
import { JobQueues } from '../src/core/queues.js';
import { citations, codeChunks, indexedFiles, pullRequests, repositories, reviewComments, reviews } from '../src/core/schema.js';
import { DATABASE } from '../src/core/tokens.js';
import { EventBus } from '../src/events/event-bus.js';
import { GitHubClient, GitHubError } from '../src/github/github-client.js';
import { GitHubErrorFilter } from '../src/github/github-error.filter.js';
import { IndexService } from '../src/indexing/index.service.js';
import { ReviewRunner } from '../src/reviews/review-runner.js';

const SECRET = 'integration-test-secret';
const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const DIFF = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,2 @@\n export const a = 1;\n+export const b = eval("2");\n';

let containers: StartedTestContainer[] = [];
let app: NestExpressApplication;
let db: Database;
let url: string;
let runner: ReviewRunner;
const github = { canWrite: true, getDiff: vi.fn(), getFile: vi.fn(), getFileShas: vi.fn(), createReview: vi.fn(), installationToken: async () => undefined };
const queues = { enqueueIndex: vi.fn(), enqueueReview: vi.fn(), close: async () => {} };
const complete = vi.fn();

beforeAll(async () => {
  const [postgres, redis] = await Promise.all([
    new GenericContainer('pgvector/pgvector:pg16')
      .withEnvironment({ POSTGRES_PASSWORD: 'test' })
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage(/ready to accept connections/, 2))
      .start(),
    new GenericContainer('redis:7-alpine').withExposedPorts(6379).start(),
  ]);
  containers = [postgres, redis];
  vi.stubEnv('DATABASE_URL', `postgresql://postgres:test@${postgres.getHost()}:${postgres.getMappedPort(5432)}/postgres`);
  vi.stubEnv('REDIS_URL', `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`);
  vi.stubEnv('GITHUB_WEBHOOK_SECRET', SECRET);

  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GitHubClient).useValue(github)
    .overrideProvider(JobQueues).useValue(queues)
    .compile();
  app = module.createNestApplication<NestExpressApplication>({ rawBody: true, logger: false });
  app.useWebSocketAdapter(new WsAdapter(app));
  app.useGlobalFilters(new GitHubErrorFilter());
  db = app.get<Database>(DATABASE);
  await runMigrations(db);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  runner = new ReviewRunner(db, github, new FakeEmbeddings(), { model: 'test', complete } as unknown as LlmProvider, app.get(EventBus));
});

afterAll(async () => {
  await app?.close();
  await Promise.all(containers.map((container) => container.stop()));
});

beforeEach(async () => {
  vi.clearAllMocks();
  github.canWrite = true;
  github.getDiff.mockResolvedValue(DIFF);
  github.getFile.mockResolvedValue('export const a = 1;\nexport const b = eval("2");\n');
  github.getFileShas.mockResolvedValue(new Map());
  github.createReview.mockResolvedValue(1);
  complete.mockResolvedValue({ value: { comments: [comment(2)] }, tokensIn: 10, tokensOut: 5 });
  await db.delete(repositories);
});

const comment = (line: number) => ({ line, side: 'right', severity: 'must_fix', body: 'Do not use eval.', suggested_patch: null, chunk_ids: [], convention_ids: [] });

async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  const response = await fetch(`${url}/api/v1${path}`, {
    method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: (response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T };
}

async function webhook(event: string, payload: unknown, secret = SECRET): Promise<number> {
  const body = JSON.stringify(payload);
  const response = await fetch(`${url}/webhooks/github`, {
    method: 'POST', body,
    headers: { 'Content-Type': 'application/json', 'X-GitHub-Event': event, 'X-Hub-Signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` },
  });
  return response.status;
}

const prEvent = (action: string, over = {}) => ({
  action,
  repository: { name: 'shop', owner: { login: 'acme' }, default_branch: 'main' },
  pull_request: { number: 7, title: 'Add b', user: { login: 'dev' }, head: { sha: HEAD }, base: { sha: BASE }, ...over },
});

async function seed() {
  const [repository] = await db.insert(repositories).values({ githubInstallationId: 1, owner: 'acme', name: 'shop', defaultBranch: 'main' }).returning();
  const [pull] = await db.insert(pullRequests).values({ repositoryId: repository!.id, number: 7, headSha: HEAD, baseSha: BASE, title: 'Add b', author: 'dev' }).returning();
  return { repositoryId: repository!.id, pullId: pull!.id };
}

describe('reviews', () => {
  it('runs a review requested from the web app and again on a re-run, without duplicates', async () => {
    const { pullId } = await seed();
    const created = await call<Review>('POST', `/pulls/${pullId}/reviews`);
    expect(created).toMatchObject({ status: 201, body: { status: 'queued' } });
    expect(queues.enqueueReview).toHaveBeenCalledWith({ reviewId: created.body.id });

    await runner.run({ reviewId: created.body.id });
    expect((await call('POST', `/reviews/${created.body.id}/rerun`)).status).toBe(202);
    await runner.run({ reviewId: created.body.id });

    const all = await call<Review[]>('GET', `/pulls/${pullId}/reviews`);
    expect(all.body).toMatchObject([{ status: 'completed', must_fix: 1, tokens_in: 10, tokens_out: 5, model: 'test' }]);
    const comments = await call<ReviewComment[]>('GET', `/reviews/${created.body.id}/comments`);
    expect(comments.body).toMatchObject([{ file_path: 'src/a.ts', line: 2, citations: [{ kind: 'diff_hunk', diff_ref: 'src/a.ts#R2' }] }]);
  });

  it('refuses a second run while one is in progress', async () => {
    const { pullId } = await seed();
    const { body } = await call<Review>('POST', `/pulls/${pullId}/reviews`);
    await db.update(reviews).set({ status: 'running' }).where(eq(reviews.id, body.id));
    expect((await call('POST', `/pulls/${pullId}/reviews`)).status).toBe(409);
  });

  it('keeps the previous comments when a re-run fails', async () => {
    const { pullId } = await seed();
    const { body } = await call<Review>('POST', `/pulls/${pullId}/reviews`);
    await runner.run({ reviewId: body.id });
    complete.mockRejectedValue(new Error('model down'));
    await expect(runner.run({ reviewId: body.id })).rejects.toThrow('model down');
    await runner.markFailed({ reviewId: body.id });
    expect((await call<Review>('GET', `/reviews/${body.id}`)).body.status).toBe('failed');
    expect(await db.$count(reviewComments)).toBe(1);
  });

  it('serves the real diff, and explains a GitHub failure', async () => {
    const { pullId } = await seed();
    expect(await call('GET', `/pulls/${pullId}/diff`)).toEqual({ status: 200, body: DIFF });
    expect(github.getDiff).toHaveBeenCalledWith(expect.objectContaining({ owner: 'acme', name: 'shop' }), BASE, HEAD);
    github.getDiff.mockRejectedValue(new GitHubError(404, 'x'));
    expect(await call('GET', `/pulls/${pullId}/diff`)).toMatchObject({ status: 502, body: { message: expect.stringContaining('private') } });
    expect((await call('GET', '/pulls/999999/diff')).status).toBe(404);
  });

  it('posts once, only when the owner opted in and an App is configured', async () => {
    const { repositoryId, pullId } = await seed();
    const { body } = await call<Review>('POST', `/pulls/${pullId}/reviews`);
    await runner.run({ reviewId: body.id });
    expect((await call('POST', `/reviews/${body.id}/post`)).status).toBe(403);
    await call('PATCH', `/repositories/${repositoryId}`, { posting_enabled: true });
    const both = await Promise.all([call<{ status: string }>('POST', `/reviews/${body.id}/post`), call<{ status: string }>('POST', `/reviews/${body.id}/post`)]);
    expect(both.map((r) => r.body.status).sort()).toEqual(['posted', 'skipped']);
    expect(github.createReview).toHaveBeenCalledTimes(1);
    github.canWrite = false;
    expect((await call('POST', `/reviews/${body.id}/post`)).status).toBe(503);
  });
});

describe('webhooks', () => {
  it('rejects a bad signature', async () => {
    expect(await webhook('pull_request', prEvent('opened'), 'wrong')).toBe(401);
  });

  it('reviews a commit once even if GitHub delivers the event again, and a new commit separately', async () => {
    const { pullId } = await seed();
    expect(await webhook('pull_request', prEvent('opened'))).toBe(202);
    const [review] = await db.select().from(reviews);
    await runner.run({ reviewId: review!.id });
    queues.enqueueReview.mockClear();
    await webhook('pull_request', prEvent('opened'));
    expect(queues.enqueueReview).not.toHaveBeenCalled();
    await webhook('pull_request', prEvent('synchronize', { head: { sha: 'c'.repeat(40) } }));
    expect(queues.enqueueReview).toHaveBeenCalledTimes(1);
    expect(await db.$count(reviews, eq(reviews.pullRequestId, pullId))).toBe(2);
    await webhook('pull_request', prEvent('closed', { merged: true }));
    expect((await db.select().from(pullRequests))[0]?.state).toBe('merged');
  });

  it('indexes on install and on pushes to the default branch only, and forgets on uninstall', async () => {
    await webhook('installation', { action: 'created', installation: { id: 5 }, repositories: [{ full_name: 'acme/shop' }] });
    const push = (ref: string) => webhook('push', { ref, repository: { name: 'shop', owner: { login: 'acme' }, default_branch: 'main' } });
    await push('refs/heads/feature');
    expect(queues.enqueueIndex).toHaveBeenCalledTimes(1);
    await push('refs/heads/main');
    expect(queues.enqueueIndex).toHaveBeenCalledTimes(2);
    await webhook('installation', { action: 'deleted', installation: { id: 5 } });
    expect(await db.$count(repositories)).toBe(0);
  });

  it('rejects a payload it does not understand', async () => {
    expect(await webhook('push', { nope: true })).toBe(400);
  });
});

describe('repositories', () => {
  it('validates input and refuses duplicates', async () => {
    const input = { owner: 'acme', name: 'shop' };
    expect((await call('POST', '/repositories', input)).status).toBe(201);
    expect((await call('POST', '/repositories', input)).status).toBe(400);
    expect((await call('POST', '/repositories', { ...input, owner: '../evil' })).status).toBe(400);
  });

  it('learns the installation number from GitHub, never from the browser', async () => {
    const input = { owner: 'acme', name: 'shop' };
    expect((await call('POST', '/repositories', { ...input, github_installation_id: 9 })).status).toBe(400);
    const { body: added } = await call<{ id: number }>('POST', '/repositories', input);
    expect(added).toMatchObject({ github_installation_id: null });

    const [pull] = await db.insert(pullRequests).values({ repositoryId: added.id, number: 7, headSha: HEAD, baseSha: BASE, title: 'Add b', author: 'dev' }).returning();
    const { body: review } = await call<Review>('POST', `/pulls/${pull!.id}/reviews`);
    await runner.run({ reviewId: review.id });
    await call('PATCH', `/repositories/${added.id}`, { posting_enabled: true });
    expect((await call('POST', `/reviews/${review.id}/post`)).status).toBe(409);

    await webhook('installation', { action: 'created', installation: { id: 5 }, repositories: [{ full_name: 'acme/shop' }] });
    expect((await call('GET', `/repositories/${added.id}`)).body).toMatchObject({ github_installation_id: 5 });
    expect((await call('POST', `/reviews/${review.id}/post`)).status).toBe(200);
  });

  it('cannot change a convention through another repository', async () => {
    const { repositoryId } = await seed();
    const rule = await call<{ id: number }>('POST', `/repositories/${repositoryId}/conventions`, { title: 'T', description: 'D' });
    expect((await call('PATCH', `/repositories/${repositoryId + 1}/conventions/${rule.body.id}`, { active: false })).status).toBe(404);
    expect(await call('PATCH', `/repositories/${repositoryId}/conventions/${rule.body.id}`, { active: false })).toMatchObject({ status: 200, body: { active: false } });
  });
});

describe('indexing', () => {
  it('re-embeds only what changed, and grounds a review in the result', async () => {
    const origin = mkdtempSync(join(tmpdir(), 'origin-'));
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: origin });
    try {
      git('init', '-q');
      writeFileSync(join(origin, 'a.ts'), 'export function evaluate(input: string) {\n  return input;\n}\n');
      writeFileSync(join(origin, 'b.py'), 'def helper():\n    return 1\n');
      git('add', '.');
      git('commit', '-qm', 'one');
      const { repositoryId, pullId } = await seed();
      const embeddings = new FakeEmbeddings();
      const embed = vi.spyOn(embeddings, 'embed');
      const indexer = new IndexService(db, embeddings, github as unknown as GitHubClient, app.get(EventBus), () => `file://${origin.replaceAll('\\', '/')}`);

      await indexer.run({ repositoryId, full: false });
      const before = await db.select().from(indexedFiles);
      expect(before.map((f) => f.path).sort()).toEqual(['a.ts', 'b.py']);
      expect((await db.select().from(repositories))[0]).toMatchObject({ indexStatus: 'ready', indexedCommitSha: git('rev-parse', 'HEAD').toString().trim() });

      const stats = await call('GET', `/repositories/${repositoryId}/index`);
      expect(stats.body).toEqual({ files: 2, chunks: 2, languages: [{ language: 'python', files: 1 }, { language: 'typescript', files: 1 }] });

      writeFileSync(join(origin, 'a.ts'), 'export function evaluate(input: number) {\n  return input;\n}\n');
      git('rm', '-q', 'b.py');
      git('commit', '-qam', 'two');
      embed.mockClear();
      await indexer.run({ repositoryId, full: false });
      expect(embed.mock.calls.map(([texts]) => texts.length)).toEqual([1]);
      expect((await db.select().from(indexedFiles)).map((f) => f.path)).toEqual(['a.ts']);
      embed.mockClear();
      await indexer.run({ repositoryId, full: false });
      expect(embed).not.toHaveBeenCalled();

      const [chunk] = await db.select().from(codeChunks);
      complete.mockResolvedValue({ value: { comments: [{ ...comment(2), chunk_ids: [chunk!.id, 424242] }] }, tokensIn: 0, tokensOut: 0 });
      const { body } = await call<Review>('POST', `/pulls/${pullId}/reviews`);
      // The reviewed commit has another version of this file, so the indexed one must not be shown.
      github.getFileShas.mockResolvedValue(new Map([['a.ts', 'other']]));
      await runner.run({ reviewId: body.id });
      expect(complete.mock.calls[0]?.[0].user).not.toContain('evaluate(input: number)');
      complete.mockClear();
      github.getFileShas.mockResolvedValue(new Map([['a.ts', git('rev-parse', 'HEAD:a.ts').toString().trim()]]));
      await runner.run({ reviewId: body.id });
      expect(complete.mock.calls[0]?.[0].user).toContain('evaluate(input: number)');
      expect((await db.select().from(citations)).map((c) => [c.kind, c.codeChunkId])).toEqual([['diff_hunk', null], ['code_chunk', chunk!.id]]);
    } finally {
      rmSync(origin, { recursive: true, force: true, maxRetries: 3 });
    }
  });
});

it('says what is configured without revealing a secret', async () => {
  const { body } = await call('GET', '/settings');
  expect(body).toEqual({ review_model: null, semantic_search: false, webhook_secret_set: true, github_app_set: false });
});

it('streams progress to the browser', async () => {
  const socket = new WebSocket(`${url.replace('http', 'ws')}/ws`);
  await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
  const received: string[] = [];
  socket.on('message', (data) => received.push((JSON.parse(String(data)) as { type: string }).type));
  const { pullId } = await seed();
  const { body } = await call<Review>('POST', `/pulls/${pullId}/reviews`);
  await runner.run({ reviewId: body.id });
  await vi.waitFor(() => expect(received).toContain('review.completed'));
  expect(received[0]).toBe('review.queued');
  socket.close();
});
