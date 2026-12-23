import {
  CITATION_KINDS, CONVENTION_SOURCES, DIFF_SIDES, INDEX_STATUSES, PULL_REQUEST_STATES, REVIEW_STATUSES, SEVERITIES,
} from '@codereviewer/shared';
import { sql, type SQL } from 'drizzle-orm';
import {
  type AnyPgColumn, bigint, boolean, check, doublePrecision, index, integer, pgTable, text, timestamp, unique, vector,
} from 'drizzle-orm/pg-core';

export const LANGUAGES = ['python', 'typescript', 'javascript', 'go', 'rust', 'java'] as const;
export type Language = (typeof LANGUAGES)[number];
export const SYMBOL_KINDS = ['function', 'class', 'method', 'module', 'block', 'other'] as const;
export type SymbolKind = (typeof SYMBOL_KINDS)[number];
export const EMBEDDING_DIMENSIONS = 1024;

const primaryId = () => bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity();
const reference = (name: string) => bigint(name, { mode: 'number' });
const timestamps = () => ({
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
});
const counter = (name: string) => integer(name).notNull().default(0);
const oneOf = (column: AnyPgColumn, values: readonly string[]): SQL =>
  sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

export const repositories = pgTable(
  'repositories',
  {
    id: primaryId(),
    githubInstallationId: reference('github_installation_id').notNull(),
    owner: text().notNull(),
    name: text().notNull(),
    defaultBranch: text('default_branch').notNull(),
    indexStatus: text('index_status', { enum: INDEX_STATUSES }).notNull().default('pending'),
    indexedCommitSha: text('indexed_commit_sha'),
    lastIndexedAt: timestamp('last_indexed_at', { withTimezone: true }),
    // Posting to GitHub is off until a repository owner opts in.
    postingEnabled: boolean('posting_enabled').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    unique('uq_repositories_owner_name').on(t.owner, t.name),
    index('ix_repositories_github_installation_id').on(t.githubInstallationId),
    check('ck_repositories_index_status', oneOf(t.indexStatus, INDEX_STATUSES)),
  ],
);

export const conventions = pgTable(
  'conventions',
  {
    id: primaryId(),
    repositoryId: reference('repository_id').notNull().references(() => repositories.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    description: text().notNull(),
    exampleCode: text('example_code'),
    source: text({ enum: CONVENTION_SOURCES }).notNull(),
    confidence: doublePrecision().notNull(),
    active: boolean().notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    index('ix_conventions_repository_id').on(t.repositoryId),
    check('ck_conventions_source', oneOf(t.source, CONVENTION_SOURCES)),
    check('ck_conventions_confidence', sql`${t.confidence} between 0 and 1`),
  ],
);

export const indexedFiles = pgTable(
  'indexed_files',
  {
    id: primaryId(),
    repositoryId: reference('repository_id').notNull().references(() => repositories.id, { onDelete: 'cascade' }),
    path: text().notNull(),
    language: text({ enum: LANGUAGES }).notNull(),
    // Git's hash of the content: an unchanged blob is never embedded twice.
    blobSha: text('blob_sha').notNull(),
    chunkCount: counter('chunk_count'),
    ...timestamps(),
  },
  (t) => [
    unique('uq_indexed_files_repository_id_path').on(t.repositoryId, t.path),
    check('ck_indexed_files_language', oneOf(t.language, LANGUAGES)),
  ],
);

export const codeChunks = pgTable(
  'code_chunks',
  {
    id: primaryId(),
    indexedFileId: reference('indexed_file_id').notNull().references(() => indexedFiles.id, { onDelete: 'cascade' }),
    symbolKind: text('symbol_kind', { enum: SYMBOL_KINDS }).notNull(),
    symbolName: text('symbol_name'),
    startLine: integer('start_line').notNull(),
    endLine: integer('end_line').notNull(),
    content: text().notNull(),
    embedding: vector({ dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    tokenCount: integer('token_count').notNull(),
    ...timestamps(),
  },
  (t) => [
    index('ix_code_chunks_indexed_file_id').on(t.indexedFileId),
    index('ix_code_chunks_embedding_hnsw').using('hnsw', t.embedding.op('vector_cosine_ops')),
    check('ck_code_chunks_symbol_kind', oneOf(t.symbolKind, SYMBOL_KINDS)),
    check('ck_code_chunks_lines', sql`${t.startLine} >= 1 and ${t.endLine} >= ${t.startLine}`),
  ],
);

export const pullRequests = pgTable(
  'pull_requests',
  {
    id: primaryId(),
    repositoryId: reference('repository_id').notNull().references(() => repositories.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    headSha: text('head_sha').notNull(),
    baseSha: text('base_sha').notNull(),
    title: text().notNull(),
    author: text().notNull(),
    state: text({ enum: PULL_REQUEST_STATES }).notNull().default('open'),
    ...timestamps(),
  },
  (t) => [
    unique('uq_pull_requests_repository_id_number').on(t.repositoryId, t.number),
    check('ck_pull_requests_state', oneOf(t.state, PULL_REQUEST_STATES)),
  ],
);

export const reviews = pgTable(
  'reviews',
  {
    id: primaryId(),
    pullRequestId: reference('pull_request_id').notNull().references(() => pullRequests.id, { onDelete: 'cascade' }),
    headSha: text('head_sha').notNull(),
    status: text({ enum: REVIEW_STATUSES }).notNull().default('queued'),
    summary: text(),
    mustFix: counter('must_fix'),
    suggestions: counter('suggestions'),
    nits: counter('nits'),
    tokensIn: counter('tokens_in'),
    tokensOut: counter('tokens_out'),
    latencyMs: counter('latency_ms'),
    model: text().notNull(),
    ...timestamps(),
  },
  (t) => [
    // One review per commit of a pull request. A re-run reuses the row instead of adding one.
    unique('uq_reviews_pull_request_id_head_sha').on(t.pullRequestId, t.headSha),
    check('ck_reviews_status', oneOf(t.status, REVIEW_STATUSES)),
  ],
);

export const reviewComments = pgTable(
  'review_comments',
  {
    id: primaryId(),
    reviewId: reference('review_id').notNull().references(() => reviews.id, { onDelete: 'cascade' }),
    filePath: text('file_path').notNull(),
    line: integer().notNull(),
    side: text({ enum: DIFF_SIDES }).notNull(),
    severity: text({ enum: SEVERITIES }).notNull(),
    body: text().notNull(),
    suggestedPatch: text('suggested_patch'),
    postedToGithub: boolean('posted_to_github').notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    index('ix_review_comments_review_id').on(t.reviewId),
    check('ck_review_comments_side', oneOf(t.side, DIFF_SIDES)),
    check('ck_review_comments_severity', oneOf(t.severity, SEVERITIES)),
    check('ck_review_comments_line', sql`${t.line} >= 1`),
  ],
);

export const citations = pgTable(
  'citations',
  {
    id: primaryId(),
    reviewCommentId: reference('review_comment_id').notNull().references(() => reviewComments.id, { onDelete: 'cascade' }),
    kind: text({ enum: CITATION_KINDS }).notNull(),
    // Evidence can be re-indexed or deleted later; the comment must survive that.
    codeChunkId: reference('code_chunk_id').references(() => codeChunks.id, { onDelete: 'set null' }),
    conventionId: reference('convention_id').references(() => conventions.id, { onDelete: 'set null' }),
    diffRef: text('diff_ref'),
    ...timestamps(),
  },
  (t) => [
    index('ix_citations_review_comment_id').on(t.reviewCommentId),
    index('ix_citations_code_chunk_id').on(t.codeChunkId),
    index('ix_citations_convention_id').on(t.conventionId),
    check(
      'ck_citations_target_matches_kind',
      sql`(${t.kind} = 'code_chunk' and ${t.conventionId} is null and ${t.diffRef} is null)
        or (${t.kind} = 'convention' and ${t.codeChunkId} is null and ${t.diffRef} is null)
        or (${t.kind} = 'diff_hunk' and ${t.codeChunkId} is null and ${t.conventionId} is null)`,
    ),
  ],
);

export type RepositoryRow = typeof repositories.$inferSelect;
export type PullRequestRow = typeof pullRequests.$inferSelect;
export type ReviewRow = typeof reviews.$inferSelect;
export type ConventionRow = typeof conventions.$inferSelect;
