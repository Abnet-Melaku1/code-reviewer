import { z } from 'zod';

const sha = z.string().regex(/^[0-9a-f]{40,64}$/);
const repository = z.object({ name: z.string(), owner: z.object({ login: z.string() }), default_branch: z.string() });
const repositoryList = z.array(z.object({ full_name: z.string().regex(/^[^/]+\/[^/]+$/) })).default([]);
const installation = z.object({ id: z.number().int().positive() });

export const installationPayload = z.object({ action: z.string(), installation, repositories: repositoryList });
export const installationRepositoriesPayload = z.object({
  action: z.string(), installation, repositories_added: repositoryList, repositories_removed: repositoryList,
});
export const pushPayload = z.object({ ref: z.string(), repository });
export const pullRequestPayload = z.object({
  action: z.string(),
  repository,
  pull_request: z.object({
    number: z.number().int().positive(),
    title: z.string(),
    merged: z.boolean().default(false),
    user: z.object({ login: z.string() }),
    head: z.object({ sha }),
    base: z.object({ sha }),
  }),
});
