import type { Citation, PullRequest, Review, ReviewComment } from '@codereviewer/shared';
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { and, asc, desc, eq, inArray, lt, ne, or } from 'drizzle-orm';
import type { Database } from '../core/database.js';
import type { Env } from '../core/env.js';
import { JobQueues } from '../core/queues.js';
import { citations, type PullRequestRow, pullRequests, repositories, reviewComments, type ReviewRow, reviews } from '../core/schema.js';
import { DATABASE, ENV } from '../core/tokens.js';
import { EventBus } from '../events/event-bus.js';
import { GitHubClient, type NewReviewComment, NOT_INSTALLED } from '../github/github-client.js';

/** A run this old belongs to a worker that died without reporting back. */
const ABANDONED_AFTER_MS = 30 * 60_000;

export const toPullRequest = (row: PullRequestRow): PullRequest => ({
  id: row.id, number: row.number, head_sha: row.headSha, base_sha: row.baseSha, title: row.title, author: row.author, state: row.state,
});

export const toReview = (row: ReviewRow): Review => ({
  id: row.id, head_sha: row.headSha, status: row.status, summary: row.summary, must_fix: row.mustFix, suggestions: row.suggestions,
  nits: row.nits, tokens_in: row.tokensIn, tokens_out: row.tokensOut, latency_ms: row.latencyMs, model: row.model,
});

export function toGitHubComment(comment: Pick<ReviewComment, 'file_path' | 'line' | 'side' | 'body' | 'suggested_patch'>): NewReviewComment {
  const suggestion = comment.suggested_patch === null ? '' : `\n\n\`\`\`suggestion\n${comment.suggested_patch}\n\`\`\``;
  return { path: comment.file_path, line: comment.line, side: comment.side === 'left' ? 'LEFT' : 'RIGHT', body: comment.body + suggestion };
}

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    @Inject(JobQueues) private readonly queues: JobQueues,
    @Inject(EventBus) private readonly events: EventBus,
    @Inject(GitHubClient) private readonly github: GitHubClient,
  ) {}

  /** Called by webhooks, which GitHub may deliver twice: a commit that is already reviewed is left alone. */
  async requestForNewCommit(pull: PullRequestRow): Promise<void> {
    const review = await this.ensureReview(pull);
    if (review.status === 'queued' || review.status === 'failed') await this.enqueue(review);
  }

  /** Called by a person, who wants a fresh run even if one exists. */
  async requestRun(pullRequestId: number): Promise<Review> {
    const [pull] = await this.db.select().from(pullRequests).where(eq(pullRequests.id, pullRequestId));
    if (!pull) throw new NotFoundException('Pull request not found');
    return toReview(await this.enqueue(await this.ensureReview(pull)));
  }

  async rerun(reviewId: number): Promise<Review> {
    return toReview(await this.enqueue(await this.findReview(reviewId)));
  }

  async listPulls(repositoryId: number): Promise<PullRequest[]> {
    const rows = await this.db.select().from(pullRequests).where(eq(pullRequests.repositoryId, repositoryId)).orderBy(desc(pullRequests.number));
    return rows.map(toPullRequest);
  }

  async listReviews(pullRequestId: number): Promise<Review[]> {
    const rows = await this.db.select().from(reviews).where(eq(reviews.pullRequestId, pullRequestId)).orderBy(asc(reviews.id));
    return rows.map(toReview);
  }

  async getReview(reviewId: number): Promise<Review> {
    return toReview(await this.findReview(reviewId));
  }

  async listComments(reviewId: number): Promise<ReviewComment[]> {
    const rows = await this.db.select().from(reviewComments).where(eq(reviewComments.reviewId, reviewId)).orderBy(asc(reviewComments.id));
    if (rows.length === 0) return [];
    const evidence = await this.db.select().from(citations).where(inArray(citations.reviewCommentId, rows.map((row) => row.id))).orderBy(asc(citations.id));
    const byComment = Map.groupBy(evidence, (row) => row.reviewCommentId);
    return rows.map((row) => ({
      id: row.id, file_path: row.filePath, line: row.line, side: row.side, severity: row.severity, body: row.body,
      suggested_patch: row.suggestedPatch, posted_to_github: row.postedToGithub,
      citations: (byComment.get(row.id) ?? []).map(
        (c): Citation => ({ kind: c.kind, code_chunk_id: c.codeChunkId, convention_id: c.conventionId, diff_ref: c.diffRef }),
      ),
    }));
  }

  /** Not stored: both commits are fixed, so GitHub always returns the same diff for them. */
  async getDiff(pullRequestId: number): Promise<string> {
    const [row] = await this.db
      .select({ pull: pullRequests, repository: repositories })
      .from(pullRequests)
      .innerJoin(repositories, eq(repositories.id, pullRequests.repositoryId))
      .where(eq(pullRequests.id, pullRequestId));
    if (!row) throw new NotFoundException('Pull request not found');
    return this.github.getDiff(row.repository, row.pull.baseSha, row.pull.headSha);
  }

  async post(reviewId: number): Promise<{ status: 'posted' | 'skipped'; posted: number }> {
    if (!this.github.canWrite) throw new ServiceUnavailableException('No GitHub App is configured, so reviews cannot be posted.');
    return this.db.transaction(async (tx) => {
      // The lock makes a double click wait, find every comment posted, and skip.
      const [review] = await tx.select().from(reviews).where(eq(reviews.id, reviewId)).for('update');
      if (!review) throw new NotFoundException('Review not found');
      const [target] = await tx
        .select({ pull: pullRequests, repository: repositories })
        .from(pullRequests)
        .innerJoin(repositories, eq(repositories.id, pullRequests.repositoryId))
        .where(eq(pullRequests.id, review.pullRequestId));
      if (!target) throw new NotFoundException('Pull request not found');
      if (target.repository.githubInstallationId === NOT_INSTALLED) throw new ConflictException('Install the GitHub App on this repository first.');
      if (!target.repository.postingEnabled) throw new ForbiddenException('Posting is disabled for this repository.');
      if (review.status !== 'completed') throw new ConflictException('The review has not completed.');

      const pending = await tx.select().from(reviewComments).where(and(eq(reviewComments.reviewId, reviewId), eq(reviewComments.postedToGithub, false)));
      if (pending.length === 0) return { status: 'skipped', posted: 0 };
      await this.github.createReview(target.repository, target.pull.number, {
        commitSha: review.headSha,
        body: review.summary ?? '',
        comments: pending.map((c) => toGitHubComment({ file_path: c.filePath, line: c.line, side: c.side, body: c.body, suggested_patch: c.suggestedPatch })),
      });
      await tx.update(reviewComments).set({ postedToGithub: true }).where(inArray(reviewComments.id, pending.map((c) => c.id)));
      return { status: 'posted', posted: pending.length };
    });
  }

  private async findReview(reviewId: number): Promise<ReviewRow> {
    const [review] = await this.db.select().from(reviews).where(eq(reviews.id, reviewId));
    if (!review) throw new NotFoundException('Review not found');
    return review;
  }

  private async ensureReview(pull: PullRequestRow): Promise<ReviewRow> {
    const model = this.env.LLM_PROVIDER === 'fake' ? 'fake' : this.env.LLM_MODEL;
    await this.db.insert(reviews).values({ pullRequestId: pull.id, headSha: pull.headSha, model }).onConflictDoNothing();
    const [review] = await this.db.select().from(reviews).where(and(eq(reviews.pullRequestId, pull.id), eq(reviews.headSha, pull.headSha)));
    if (!review) throw new NotFoundException('Pull request not found');
    return review;
  }

  private async enqueue(review: ReviewRow): Promise<ReviewRow> {
    const abandoned = new Date(Date.now() - ABANDONED_AFTER_MS);
    const [queued] = await this.db
      .update(reviews)
      .set({ status: 'queued' })
      .where(and(eq(reviews.id, review.id), or(ne(reviews.status, 'running'), lt(reviews.updatedAt, abandoned))))
      .returning();
    if (!queued) throw new ConflictException('A review is already running for this pull request.');
    await this.queues.enqueueReview({ reviewId: queued.id });
    await this.events.publish({ type: 'review.queued', review_id: queued.id, pull_request_id: queued.pullRequestId });
    return queued;
  }
}
