import type { Convention, createConventionSchema, createRepositorySchema, IndexStats, Repository } from '@codereviewer/shared';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Database } from '../core/database.js';
import { JobQueues } from '../core/queues.js';
import { type ConventionRow, conventions, indexedFiles, repositories, type RepositoryRow } from '../core/schema.js';
import { DATABASE } from '../core/tokens.js';
import { NOT_INSTALLED } from '../github/github-client.js';

const toRepository = (row: RepositoryRow): Repository => ({
  id: row.id, github_installation_id: row.githubInstallationId === NOT_INSTALLED ? null : row.githubInstallationId, owner: row.owner, name: row.name, default_branch: row.defaultBranch,
  index_status: row.indexStatus, indexed_commit_sha: row.indexedCommitSha, last_indexed_at: row.lastIndexedAt?.toISOString() ?? null,
  posting_enabled: row.postingEnabled,
});

const toConvention = (row: ConventionRow): Convention => ({
  id: row.id, title: row.title, description: row.description, example_code: row.exampleCode, source: row.source,
  confidence: row.confidence, active: row.active,
});

@Injectable()
export class RepositoriesService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(JobQueues) private readonly queues: JobQueues,
  ) {}

  async list(): Promise<Repository[]> {
    return (await this.db.select().from(repositories).orderBy(asc(repositories.id))).map(toRepository);
  }

  async get(id: number): Promise<Repository> {
    const [row] = await this.db.select().from(repositories).where(eq(repositories.id, id));
    if (!row) throw new NotFoundException('Repository not found');
    return toRepository(row);
  }

  async create(input: z.output<typeof createRepositorySchema>): Promise<Repository> {
    const [row] = await this.db
      .insert(repositories)
      .values({ githubInstallationId: NOT_INSTALLED, owner: input.owner, name: input.name, defaultBranch: input.default_branch })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new BadRequestException('Repository already registered');
    await this.queues.enqueueIndex({ repositoryId: row.id, full: false });
    return toRepository(row);
  }

  async setPosting(id: number, postingEnabled: boolean): Promise<Repository> {
    const [row] = await this.db.update(repositories).set({ postingEnabled }).where(eq(repositories.id, id)).returning();
    if (!row) throw new NotFoundException('Repository not found');
    return toRepository(row);
  }

  async reindex(id: number): Promise<{ status: 'enqueued' }> {
    await this.get(id);
    await this.queues.enqueueIndex({ repositoryId: id, full: true });
    return { status: 'enqueued' };
  }

  async indexStats(id: number): Promise<IndexStats> {
    await this.get(id);
    const files = sql<number>`count(*)`.mapWith(Number);
    const rows = await this.db
      .select({ language: indexedFiles.language, files, chunks: sql<number>`sum(${indexedFiles.chunkCount})`.mapWith(Number) })
      .from(indexedFiles)
      .where(eq(indexedFiles.repositoryId, id))
      .groupBy(indexedFiles.language)
      .orderBy(desc(files), asc(indexedFiles.language));
    return {
      files: rows.reduce((sum, row) => sum + row.files, 0),
      chunks: rows.reduce((sum, row) => sum + row.chunks, 0),
      languages: rows.map(({ language, files }) => ({ language, files })),
    };
  }

  async listConventions(repositoryId: number): Promise<Convention[]> {
    await this.get(repositoryId);
    const rows = await this.db.select().from(conventions).where(eq(conventions.repositoryId, repositoryId)).orderBy(asc(conventions.id));
    return rows.map(toConvention);
  }

  async addConvention(repositoryId: number, input: z.output<typeof createConventionSchema>): Promise<Convention> {
    await this.get(repositoryId);
    const [row] = await this.db
      .insert(conventions)
      .values({
        repositoryId, title: input.title, description: input.description, exampleCode: input.example_code || null,
        source: 'user_defined', confidence: 1,
      })
      .returning();
    if (!row) throw new Error('Insert returned no row');
    return toConvention(row);
  }

  async setConventionActive(repositoryId: number, conventionId: number, active: boolean): Promise<Convention> {
    const [row] = await this.db
      .update(conventions)
      .set({ active })
      .where(and(eq(conventions.id, conventionId), eq(conventions.repositoryId, repositoryId)))
      .returning();
    if (!row) throw new NotFoundException('Convention not found');
    return toConvention(row);
  }
}
