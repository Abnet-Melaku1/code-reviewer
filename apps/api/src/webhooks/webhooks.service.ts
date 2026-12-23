import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database } from '../core/database.js';
import { JobQueues } from '../core/queues.js';
import { type PullRequestRow, pullRequests, repositories, type RepositoryRow } from '../core/schema.js';
import { DATABASE } from '../core/tokens.js';
import { ReviewsService } from '../reviews/reviews.service.js';
import { installationPayload, installationRepositoriesPayload, pullRequestPayload, pushPayload } from './payloads.js';

const REVIEWED_ACTIONS = new Set(['opened', 'synchronize', 'reopened']);

@Injectable()
export class WebhooksService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(JobQueues) private readonly queues: JobQueues,
    @Inject(ReviewsService) private readonly reviews: ReviewsService,
  ) {}

  async handle(event: string, payload: unknown): Promise<void> {
    switch (event) {
      case 'installation': {
        const { action, installation, repositories: added } = installationPayload.parse(payload);
        if (action === 'created') await this.connect(installation.id, added);
        if (action === 'deleted') await this.db.delete(repositories).where(eq(repositories.githubInstallationId, installation.id));
        return;
      }
      case 'installation_repositories': {
        const body = installationRepositoriesPayload.parse(payload);
        await this.connect(body.installation.id, body.repositories_added);
        for (const { full_name } of body.repositories_removed) {
          const [owner = '', name = ''] = full_name.split('/');
          await this.db.delete(repositories).where(this.named(owner, name));
        }
        return;
      }
      case 'push':
        return this.onPush(pushPayload.parse(payload));
      case 'pull_request':
        return this.onPullRequest(pullRequestPayload.parse(payload));
    }
  }

  private async connect(installationId: number, added: { full_name: string }[]): Promise<void> {
    for (const { full_name } of added) {
      const [owner = '', name = ''] = full_name.split('/');
      const [row] = await this.db
        .insert(repositories)
        // GitHub leaves the branch out of this event; the first push corrects it.
        .values({ githubInstallationId: installationId, owner, name, defaultBranch: 'main' })
        .onConflictDoUpdate({ target: [repositories.owner, repositories.name], set: { githubInstallationId: installationId } })
        .returning({ id: repositories.id });
      if (row) await this.queues.enqueueIndex({ repositoryId: row.id, full: false });
    }
  }

  private async onPush({ ref, repository }: z.output<typeof pushPayload>): Promise<void> {
    if (ref !== `refs/heads/${repository.default_branch}`) return;
    const [row] = await this.db
      .update(repositories)
      .set({ defaultBranch: repository.default_branch })
      .where(this.named(repository.owner.login, repository.name))
      .returning({ id: repositories.id });
    if (row) await this.queues.enqueueIndex({ repositoryId: row.id, full: false });
  }

  private async onPullRequest({ action, repository, pull_request: pull }: z.output<typeof pullRequestPayload>): Promise<void> {
    const [repo] = await this.db.select().from(repositories).where(this.named(repository.owner.login, repository.name));
    if (!repo) return;
    if (action === 'closed') {
      await this.db
        .update(pullRequests)
        .set({ state: pull.merged ? 'merged' : 'closed' })
        .where(and(eq(pullRequests.repositoryId, repo.id), eq(pullRequests.number, pull.number)));
    } else if (REVIEWED_ACTIONS.has(action)) {
      const row = await this.savePullRequest(repo, {
        number: pull.number, title: pull.title, author: pull.user.login, headSha: pull.head.sha, baseSha: pull.base.sha,
      });
      await this.reviews.requestForNewCommit(row);
    }
  }

  async savePullRequest(
    repository: Pick<RepositoryRow, 'id'>,
    pull: Pick<PullRequestRow, 'number' | 'title' | 'author' | 'headSha' | 'baseSha'> & { state?: PullRequestRow['state'] },
  ): Promise<PullRequestRow> {
    const values = { ...pull, state: pull.state ?? 'open' };
    const [row] = await this.db
      .insert(pullRequests)
      .values({ ...values, repositoryId: repository.id })
      .onConflictDoUpdate({ target: [pullRequests.repositoryId, pullRequests.number], set: values })
      .returning();
    if (!row) throw new Error('Upsert returned no row');
    return row;
  }

  private named(owner: string, name: string) {
    return and(eq(repositories.owner, owner), eq(repositories.name, name));
  }
}
