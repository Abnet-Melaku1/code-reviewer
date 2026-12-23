# CodeReviewer.ai

Reviews pull requests against your own codebase. It indexes a repository, finds the code and team
conventions related to each change, and leaves comments that cite their evidence.

## How it works

1. **Index.** The worker clones the repository, splits files by function and class with tree-sitter,
   and stores embeddings in Postgres (pgvector). After a push, only files whose content changed are
   embedded again.
2. **Review.** For each changed hunk, it finds the most similar code and the active conventions, and
   asks the model for structured findings.
3. **Ground.** A finding is dropped if its line is not in the diff, and any evidence the model was not
   given is removed.
4. **Show.** The web app shows the diff with the comments beside it, and live progress over a WebSocket.
   Posting to GitHub is off until enabled for a repository.

## Stack

Claude · NestJS · BullMQ + Redis · PostgreSQL + pgvector · Drizzle · Zod · Next.js · pnpm workspaces

| Path | Contents |
| --- | --- |
| `apps/api` | HTTP and WebSocket API (`src/main.ts`) and background worker (`src/worker.ts`) |
| `apps/web` | Review interface |
| `packages/shared` | API contracts and the diff parser, used by both |

## Run it

Needs Node.js 24, pnpm 10, Git and Docker.

```bash
pnpm install                                  # install and build the shared package
docker compose up -d --wait                   # start Postgres and Redis
cp apps/api/.env.example apps/api/.env        # create local settings
pnpm --filter @codereviewer/api db:migrate    # create the tables

pnpm --filter @codereviewer/api dev           # API on http://127.0.0.1:8000
pnpm --filter @codereviewer/api dev:worker    # worker, in a second terminal
pnpm --filter @codereviewer/web dev           # web app on http://localhost:3000, in a third

pnpm --filter @codereviewer/api import-pr sindresorhus/ky#881   # load a public pull request
```

Without keys, a stand-in model leaves clearly labelled demo notes. For real reviews, set
`LLM_PROVIDER=claude` in `apps/api/.env` and give it access:

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

Related code is found by matching words until you set `EMBEDDINGS_PROVIDER=voyage` and
`VOYAGE_API_KEY`. Re-index after changing it, because embeddings from different models cannot be
compared:

```bash
curl -X POST http://127.0.0.1:8000/api/v1/repositories/1/reindex    # rebuild the index of repository 1
```

## Tests

```bash
pnpm check                                          # types, lint, unit tests and build
pnpm --filter @codereviewer/api test:integration    # real Postgres and Redis, needs Docker
```

## Current limits

- There are no user accounts, so the API only listens on your own machine. Do not expose it.
- Python, TypeScript and JavaScript are split by symbol. Go, Rust and Java use fixed windows.
- Conventions are written by you; they are not learned from the code yet.
- Review quality has not been measured against a set of real pull requests yet.
