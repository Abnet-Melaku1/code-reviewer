import { z } from 'zod';

// The single source of truth for what crosses the API and WebSocket boundaries.
// The API validates and serialises with these; the web app infers its types from them.

export const SEVERITIES = ['must_fix', 'suggestion', 'nit', 'context'] as const;
export const INDEX_STATUSES = ['pending', 'indexing', 'ready', 'error'] as const;
export const PULL_REQUEST_STATES = ['open', 'closed', 'merged'] as const;
export const REVIEW_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
export const DIFF_SIDES = ['left', 'right'] as const;
export const CITATION_KINDS = ['code_chunk', 'convention', 'diff_hunk'] as const;
export const CONVENTION_SOURCES = ['inferred', 'from_review', 'user_defined'] as const;

const id = z.number().int().positive();
const count = z.number().int().nonnegative();

export const repositorySchema = z.object({
  id,
  /** Null until the GitHub App is installed on the repository. */
  github_installation_id: id.nullable(),
  owner: z.string(),
  name: z.string(),
  default_branch: z.string(),
  index_status: z.enum(INDEX_STATUSES),
  indexed_commit_sha: z.string().nullable(),
  last_indexed_at: z.string().nullable(),
  posting_enabled: z.boolean(),
});
export type Repository = z.infer<typeof repositorySchema>;

export const indexStatsSchema = z.object({
  files: count,
  chunks: count,
  languages: z.array(z.object({ language: z.string(), files: count })),
});
export type IndexStats = z.infer<typeof indexStatsSchema>;

/** What is configured on the server. Never the secrets themselves. */
export const settingsSchema = z.object({
  /** Null while the stand-in model writes demo notes. */
  review_model: z.string().nullable(),
  semantic_search: z.boolean(),
  webhook_secret_set: z.boolean(),
  github_app_set: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;

export const pullRequestSchema = z.object({
  id,
  number: id,
  head_sha: z.string(),
  base_sha: z.string(),
  title: z.string(),
  author: z.string(),
  state: z.enum(PULL_REQUEST_STATES),
});
export type PullRequest = z.infer<typeof pullRequestSchema>;

export const conventionSchema = z.object({
  id,
  title: z.string(),
  description: z.string(),
  example_code: z.string().nullable(),
  source: z.enum(CONVENTION_SOURCES),
  confidence: z.number().min(0).max(1),
  active: z.boolean(),
});
export type Convention = z.infer<typeof conventionSchema>;

export const citationSchema = z.object({
  kind: z.enum(CITATION_KINDS),
  code_chunk_id: id.nullable(),
  convention_id: id.nullable(),
  diff_ref: z.string().nullable(),
});
export type Citation = z.infer<typeof citationSchema>;

export const reviewCommentSchema = z.object({
  id,
  file_path: z.string(),
  line: id,
  side: z.enum(DIFF_SIDES),
  severity: z.enum(SEVERITIES),
  body: z.string(),
  suggested_patch: z.string().nullable(),
  posted_to_github: z.boolean(),
  citations: z.array(citationSchema).min(1),
});
export type ReviewComment = z.infer<typeof reviewCommentSchema>;

export const reviewSchema = z.object({
  id,
  head_sha: z.string(),
  status: z.enum(REVIEW_STATUSES),
  summary: z.string().nullable(),
  must_fix: count,
  suggestions: count,
  nits: count,
  tokens_in: count,
  tokens_out: count,
  latency_ms: count,
  model: z.string(),
});
export type Review = z.infer<typeof reviewSchema>;

// GitHub's own naming rules. They also keep owner/name safe to place in a URL.
const githubOwner = z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
const githubRepoName = z
  .string()
  .regex(/^[A-Za-z0-9._-]{1,100}$/)
  .refine((name) => name !== '.' && name !== '..');

export const createRepositorySchema = z.strictObject({
  owner: githubOwner,
  name: githubRepoName,
  default_branch: z.string().trim().min(1).max(255).default('main'),
});
export const updateRepositorySchema = z.strictObject({ posting_enabled: z.boolean() });
export const createConventionSchema = z.strictObject({
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().min(1).max(4000),
  example_code: z.string().max(8000).nullish(),
});
export const updateConventionSchema = z.strictObject({ active: z.boolean() });

export const liveEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('index.progress'), repository_id: id, phase: z.string(), files_done: count, files_total: count }),
  z.object({ type: z.literal('index.status'), repository_id: id, index_status: z.enum(INDEX_STATUSES) }),
  z.object({ type: z.literal('review.queued'), review_id: id, pull_request_id: id }),
  z.object({ type: z.literal('review.progress'), review_id: id, phase: z.string(), hunks_done: count, hunks_total: count }),
  z.object({ type: z.literal('review.comment'), review_id: id, comment: z.object({ file_path: z.string(), line: id }) }),
  z.object({ type: z.literal('review.completed'), review_id: id, summary: z.string(), must_fix: count, suggestions: count, nits: count }),
  z.object({ type: z.literal('review.failed'), review_id: id, error: z.string() }),
]);
export type LiveEvent = z.infer<typeof liveEventSchema>;
