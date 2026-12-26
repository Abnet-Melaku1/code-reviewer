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

## Review quality

Measured on 10 public changes that each introduced a known bug, fixed later by the same project.
Claude Haiku 5.5 reviews all ten for about $0.08. After the first run, a generic starter rule was removed
and the model was told to report only problems it can prove.

| | First run | After the changes |
| --- | --- | --- |
| Known bugs caught | 5 of 10 | 6 of 10 |
| Comments that were correct | 25 of 40 | 18 of 26 |
| False alarms | 15 | 8 |

One correct comment describes a second bug in sqlglot that the project's later fix does not cover: with
the Teradata dialect, `UPPER(title)` no longer parses. It was still there on 25 December 2026.

Read the numbers with care. Ten cases is a small sample, and results vary between runs. The changes were
made after seeing these same cases, so they may help less on other code. The code is public, so the model
may have seen it, and 11 of the 18 correct comments come from one untidy pull request. The verdicts were
made by Claude Opus 5.6, by reading or running the code. The reason for each is in the files for the
[first](apps/api/eval/results/2026-12-25.json) and [latest](apps/api/eval/results/latest.json) run.

```bash
pnpm --filter @codereviewer/api eval:report    # print the saved result, free
pnpm --filter @codereviewer/api eval           # rehearse without calling Claude, free, needs Docker
pnpm --filter @codereviewer/api eval --paid    # review again; costs money and replaces the saved result
```

## Current limits

- There are no user accounts, so the API only listens on your own machine. Do not expose it.
- Python, TypeScript and JavaScript are split by symbol. Go, Rust and Java use fixed windows.
- Conventions are written by you; they are not learned from the code yet.
- Each part of a diff is reviewed on its own, so a cause in one file and its effect in another can be missed.
