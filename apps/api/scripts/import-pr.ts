import 'reflect-metadata';
import { createRepositorySchema } from '@codereviewer/shared';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import { GitHubClient, NOT_INSTALLED } from '../src/github/github-client.js';
import { RepositoriesService } from '../src/repositories/repositories.service.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';
import { WebhooksService } from '../src/webhooks/webhooks.service.js';

// Loads one pull request of a public repository, as if GitHub had sent the webhook.
const [, owner, name, number] = /^([^/]+)\/([^/#]+)#(\d+)$/.exec(process.argv[2] ?? '') ?? [];
if (!owner || !name || !number) {
  console.error('Usage: pnpm --filter @codereviewer/api import-pr owner/repo#123');
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
try {
  const service = app.get(RepositoriesService);
  const input = createRepositorySchema.parse({ owner, name });
  const repository = (await service.list()).find((r) => r.owner === owner && r.name === name) ?? (await service.create(input));
  const pull = await app.get(GitHubClient).getPullRequest({ owner, name, githubInstallationId: repository.github_installation_id ?? NOT_INSTALLED }, Number(number));
  const row = await app.get(WebhooksService).savePullRequest(repository, {
    number: pull.number, title: pull.title, author: pull.user.login, headSha: pull.head.sha, baseSha: pull.base.sha,
    state: pull.merged ? 'merged' : pull.state,
  });
  await app.get(ReviewsService).requestForNewCommit(row);
  console.log(`Imported "${pull.title}". Open the review queue in the web app.`);
} finally {
  await app.close();
}
