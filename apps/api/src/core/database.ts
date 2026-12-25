import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export type Database = NodePgDatabase & { $client: pg.Pool };

export function createDatabase(url: string): Database {
  // Searches filter by file. Without this, pgvector filters after picking the nearest rows and may return too few.
  return drizzle(new pg.Pool({ connectionString: url, options: '-c hnsw.iterative_scan=strict_order' }));
}

export async function runMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
}
