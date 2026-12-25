import { type DiffHunk, parseDiff } from '@codereviewer/shared';
import { and, cosineDistance, eq, sql } from 'drizzle-orm';
import type { EmbeddingsProvider, LlmProvider } from '../ai/types.js';
import type { Database } from '../core/database.js';
import type { ReviewJob } from '../core/queues.js';
import { citations, codeChunks, conventions, indexedFiles, pullRequests, repositories, reviewComments, reviews } from '../core/schema.js';
import type { EventBus } from '../events/event-bus.js';
import type { GitHubClient } from '../github/github-client.js';
import { type GroundedComment, groundFindings } from './grounding.js';
import { buildPrompt, type Evidence, findingsSchema, surroundingCode, SYSTEM_PROMPT } from './prompt.js';

const CHUNKS_PER_HUNK = 5;
const PARALLEL_HUNKS = 4;
/** Bounds the cost of one review. The summary says so when a pull request is larger. */
const MAX_HUNKS = 100;
const GENERATED = /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|uv\.lock|poetry\.lock|Cargo\.lock|go\.sum)$|\.min\.(js|css)$/;

interface Target {
  path: string;
  hunk: DiffHunk;
}

export class ReviewRunner {
  constructor(
    private readonly db: Database,
    private readonly github: Pick<GitHubClient, 'getDiff' | 'getFile' | 'getFileShas'>,
    private readonly embeddings: EmbeddingsProvider,
    private readonly llm: LlmProvider,
    private readonly events: EventBus,
  ) {}

  /** Safe to repeat: comments are replaced in one transaction, so a retry never duplicates them. */
  async run({ reviewId }: ReviewJob): Promise<void> {
    const [job] = await this.db
      .select({ review: reviews, pull: pullRequests, repository: repositories })
      .from(reviews)
      .innerJoin(pullRequests, eq(pullRequests.id, reviews.pullRequestId))
      .innerJoin(repositories, eq(repositories.id, pullRequests.repositoryId))
      .where(eq(reviews.id, reviewId));
    if (!job) return; // disconnected while the job waited

    const startedAt = Date.now();
    await this.db.update(reviews).set({ status: 'running' }).where(eq(reviews.id, reviewId));
    await this.progress(reviewId, 'Fetching the diff...', 0, 0);

    const diff = await this.github.getDiff(job.repository, job.pull.baseSha, job.review.headSha);
    const all: Target[] = parseDiff(diff)
      .filter((file) => file.status !== 'deleted' && !GENERATED.test(file.path))
      .flatMap((file) => file.hunks.map((hunk) => ({ path: file.path, hunk })));
    const targets = all.slice(0, MAX_HUNKS);

    const rules = await this.db
      .select({ id: conventions.id, title: conventions.title, description: conventions.description, exampleCode: conventions.exampleCode })
      .from(conventions)
      .where(and(eq(conventions.repositoryId, job.repository.id), eq(conventions.active, true)));

    const currentFiles = await this.filesUnchangedIn(job.repository, job.review.headSha);
    const contents = new Map<string, Promise<string>>();
    const fileAtHead = (path: string) => {
      const content = contents.get(path) ?? this.github.getFile(job.repository, path, job.review.headSha);
      contents.set(path, content);
      return content;
    };

    const comments: GroundedComment[] = [];
    let tokensIn = 0;
    let tokensOut = 0;
    for (let i = 0; i < targets.length; i += PARALLEL_HUNKS) {
      const batch = targets.slice(i, i + PARALLEL_HUNKS);
      await this.progress(reviewId, `Reviewing ${batch[0]?.path}...`, i, targets.length);
      const vectors = await this.embeddings.embed(batch.map(({ hunk }) => hunk.lines.map((line) => line.text).join('\n') || ' '), 'query');
      const results = await Promise.all(
        batch.map(async ({ path, hunk }, index) => {
          const evidence: Evidence = { conventions: rules, chunks: await this.similarChunks(currentFiles, vectors[index] ?? []) };
          const surrounding = surroundingCode(await fileAtHead(path), hunk);
          const result = await this.llm.complete({ system: SYSTEM_PROMPT, user: buildPrompt(path, hunk, surrounding, evidence), schema: findingsSchema });
          return { ...result, comments: groundFindings(path, hunk, evidence, result.value.comments) };
        }),
      );
      for (const result of results) {
        comments.push(...result.comments);
        tokensIn += result.tokensIn;
        tokensOut += result.tokensOut;
      }
    }

    const count = (severity: GroundedComment['severity']) => comments.filter((comment) => comment.severity === severity).length;
    const counts = { mustFix: count('must_fix'), suggestions: count('suggestion'), nits: count('nit') };
    const summary = summarize(targets.length, all.length, counts);
    await this.db.transaction(async (tx) => {
      await tx.delete(reviewComments).where(eq(reviewComments.reviewId, reviewId));
      for (const { citations: evidence, ...comment } of comments) {
        const [row] = await tx.insert(reviewComments).values({ ...comment, reviewId }).returning({ id: reviewComments.id });
        if (!row) throw new Error('Insert returned no row');
        await tx.insert(citations).values(evidence.map((citation) => ({ ...citation, reviewCommentId: row.id })));
      }
      await tx
        .update(reviews)
        .set({ status: 'completed', summary, ...counts, tokensIn, tokensOut, latencyMs: Date.now() - startedAt, model: this.llm.model })
        .where(eq(reviews.id, reviewId));
    });

    for (const comment of comments) {
      await this.events.publish({ type: 'review.comment', review_id: reviewId, comment: { file_path: comment.filePath, line: comment.line } });
    }
    await this.events.publish({
      type: 'review.completed', review_id: reviewId, summary,
      must_fix: counts.mustFix, suggestions: counts.suggestions, nits: counts.nits,
    });
  }

  async markFailed({ reviewId }: ReviewJob): Promise<void> {
    await this.db.update(reviews).set({ status: 'failed' }).where(eq(reviews.id, reviewId));
    // The cause is in the worker's log. It may hold internals, so browsers only learn that it failed.
    await this.events.publish({ type: 'review.failed', review_id: reviewId, error: 'The review could not be completed.' });
  }

  /**
   * The index follows the default branch, which may be ahead of the reviewed commit or behind it.
   * Only files that are identical in both may serve as evidence; others would describe different code.
   */
  private async filesUnchangedIn(repository: typeof repositories.$inferSelect, commitSha: string): Promise<number[]> {
    const [shas, indexed] = await Promise.all([
      this.github.getFileShas(repository, commitSha),
      this.db
        .select({ id: indexedFiles.id, path: indexedFiles.path, blobSha: indexedFiles.blobSha })
        .from(indexedFiles)
        .where(eq(indexedFiles.repositoryId, repository.id)),
    ]);
    return indexed.filter((file) => shas.get(file.path) === file.blobSha).map((file) => file.id);
  }

  private similarChunks(fileIds: number[], vector: number[]): Promise<Evidence['chunks']> {
    return this.db
      .select({
        id: codeChunks.id, path: indexedFiles.path, symbolName: codeChunks.symbolName,
        startLine: codeChunks.startLine, endLine: codeChunks.endLine, content: codeChunks.content,
      })
      .from(codeChunks)
      .innerJoin(indexedFiles, eq(indexedFiles.id, codeChunks.indexedFileId))
      .where(sql`${indexedFiles.id} = any(${sql.param(fileIds)}::bigint[])`)
      .orderBy(cosineDistance(codeChunks.embedding, vector))
      .limit(CHUNKS_PER_HUNK);
  }

  private progress(reviewId: number, phase: string, done: number, total: number): Promise<void> {
    return this.events.publish({ type: 'review.progress', review_id: reviewId, phase, hunks_done: done, hunks_total: total });
  }
}

export function summarize(reviewed: number, total: number, counts: { mustFix: number; suggestions: number; nits: number }): string {
  if (total === 0) return 'There is no reviewable code in this pull request.';
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const found = [
    counts.mustFix > 0 && plural(counts.mustFix, 'must-fix issue'),
    counts.suggestions > 0 && plural(counts.suggestions, 'suggestion'),
    counts.nits > 0 && plural(counts.nits, 'nit'),
  ].filter((part) => part !== false);
  const scope = reviewed < total ? `the first ${reviewed} of ${total} changes` : plural(reviewed, 'change');
  return `Reviewed ${scope} and found ${found.join(', ') || 'no problems'}.`;
}
