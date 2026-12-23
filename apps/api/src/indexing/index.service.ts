import { and, eq, inArray } from 'drizzle-orm';
import type { EmbeddingsProvider } from '../ai/types.js';
import type { Database } from '../core/database.js';
import type { IndexJob } from '../core/queues.js';
import { codeChunks, conventions, indexedFiles, repositories } from '../core/schema.js';
import type { EventBus } from '../events/event-bus.js';
import type { GitHubClient } from '../github/github-client.js';
import { Checkout, type SourceFile } from './checkout.js';
import { type Chunk, chunkCode } from './chunker.js';

const EMBED_BATCH = 64;
const INSERT_BATCH = 200;

export interface IndexPlan {
  /** New files and files whose content changed. */
  toEmbed: SourceFile[];
  /** Paths whose stored chunks are out of date. */
  toDelete: string[];
}

/** Compares git's own content hashes. Works the same after a push, a force push or a missed webhook. */
export function planIndex(current: SourceFile[], stored: { path: string; blobSha: string }[], full: boolean): IndexPlan {
  const storedShas = new Map(stored.map((file) => [file.path, file.blobSha]));
  const toEmbed = current.filter((file) => full || storedShas.get(file.path) !== file.blobSha);
  const unchanged = new Set(current.filter((file) => !toEmbed.includes(file)).map((file) => file.path));
  return { toEmbed, toDelete: stored.map((file) => file.path).filter((path) => !unchanged.has(path)) };
}

export class IndexService {
  constructor(
    private readonly db: Database,
    private readonly embeddings: EmbeddingsProvider,
    private readonly github: GitHubClient,
    private readonly events: EventBus,
    private readonly cloneUrl = (owner: string, name: string) => `https://github.com/${owner}/${name}.git`,
  ) {}

  async run({ repositoryId, full }: IndexJob): Promise<void> {
    const [repository] = await this.db.select().from(repositories).where(eq(repositories.id, repositoryId));
    if (!repository) return; // disconnected while the job waited
    await this.setStatus(repositoryId, 'indexing');
    await this.progress(repositoryId, 'Cloning repository...', 0, 0);

    const token = await this.github.installationToken(repository.githubInstallationId);
    await using checkout = await Checkout.clone(this.cloneUrl(repository.owner, repository.name), token);
    const stored = await this.db
      .select({ path: indexedFiles.path, blobSha: indexedFiles.blobSha })
      .from(indexedFiles)
      .where(eq(indexedFiles.repositoryId, repositoryId));
    const plan = planIndex(await checkout.sourceFiles(), stored, full);

    const files: { file: SourceFile; chunks: Chunk[] }[] = [];
    for (const file of plan.toEmbed) {
      const content = await checkout.read(file.path);
      files.push({ file, chunks: content ? await chunkCode(content, file.language, file.path) : [] });
    }
    const vectors = await this.embed(repositoryId, files);
    const commitSha = await checkout.commitSha();

    // One transaction, so reviews never see a half-updated index.
    await this.db.transaction(async (tx) => {
      for (let i = 0; i < plan.toDelete.length; i += INSERT_BATCH) {
        const paths = plan.toDelete.slice(i, i + INSERT_BATCH);
        await tx.delete(indexedFiles).where(and(eq(indexedFiles.repositoryId, repositoryId), inArray(indexedFiles.path, paths)));
      }
      let next = 0;
      for (const { file, chunks } of files) {
        const [row] = await tx
          .insert(indexedFiles)
          .values({ repositoryId, path: file.path, language: file.language, blobSha: file.blobSha, chunkCount: chunks.length })
          .returning({ id: indexedFiles.id });
        if (!row) throw new Error('Insert returned no row');
        const rows = chunks.map((chunk) => ({ ...chunk, indexedFileId: row.id, embedding: vectors[next++] ?? [] }));
        for (let i = 0; i < rows.length; i += INSERT_BATCH) await tx.insert(codeChunks).values(rows.slice(i, i + INSERT_BATCH));
      }
      await this.seedConvention(tx, repositoryId);
      await tx
        .update(repositories)
        .set({ indexStatus: 'ready', indexedCommitSha: commitSha, lastIndexedAt: new Date() })
        .where(eq(repositories.id, repositoryId));
    });
    await this.progress(repositoryId, 'Index is up to date.', files.length, files.length);
    await this.events.publish({ type: 'index.status', repository_id: repositoryId, index_status: 'ready' });
  }

  async markFailed({ repositoryId }: IndexJob): Promise<void> {
    await this.setStatus(repositoryId, 'error');
  }

  private async embed(repositoryId: number, files: { chunks: Chunk[] }[]): Promise<number[][]> {
    const texts = files.flatMap(({ chunks }) => chunks.map((chunk) => chunk.content));
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      vectors.push(...(await this.embeddings.embed(texts.slice(i, i + EMBED_BATCH), 'document')));
      const done = Math.floor((files.length * vectors.length) / texts.length);
      await this.progress(repositoryId, 'Embedding changed files...', done, files.length);
    }
    if (vectors.length !== texts.length) throw new Error('The embeddings provider returned a different number of vectors');
    return vectors;
  }

  /** Gives a new repository one rule to start from; the user edits or disables it. */
  private async seedConvention(tx: Pick<Database, 'select' | 'insert'>, repositoryId: number): Promise<void> {
    const existing = await tx.select({ id: conventions.id }).from(conventions).where(eq(conventions.repositoryId, repositoryId)).limit(1);
    if (existing.length > 0) return;
    await tx.insert(conventions).values({
      repositoryId, title: 'Explicit types and descriptive names', source: 'inferred', confidence: 0.8,
      description: 'Use explicit typing and descriptive names across the codebase.',
    });
  }

  private async setStatus(repositoryId: number, status: 'indexing' | 'error'): Promise<void> {
    await this.db.update(repositories).set({ indexStatus: status }).where(eq(repositories.id, repositoryId));
    await this.events.publish({ type: 'index.status', repository_id: repositoryId, index_status: status });
  }

  private progress(repositoryId: number, phase: string, done: number, total: number): Promise<void> {
    return this.events.publish({ type: 'index.progress', repository_id: repositoryId, phase, files_done: done, files_total: total });
  }
}
