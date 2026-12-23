import { createDatabase, runMigrations } from './core/database.js';
import { parseEnv } from './core/env.js';

const db = createDatabase(parseEnv(process.env).DATABASE_URL);
try {
  await runMigrations(db);
  console.log('Database is up to date.');
} finally {
  await db.$client.end();
}
