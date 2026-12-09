/**
 * Minimal forward-only migrator: applies db/migrations/*.sql in order, once each.
 *   node dist/src/db/migrate.js          apply pending
 *   node dist/src/db/migrate.js --reset  drop everything first (local only)
 */
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { loadConfig } from '../config.js';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '../../../db/migrations');

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new pg.Client({ connectionString: config.DATABASE_URL });
  await client.connect();
  try {
    if (process.argv.includes('--reset')) {
      if (config.NODE_ENV === 'production') throw new Error('Refusing to reset a production database');
      await client.query('drop schema public cascade; create schema public;');
      console.log('Dropped all tables');
    }
    await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    const applied = new Set((await client.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name));
    const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(join(MIGRATIONS, file), 'utf8');
      await client.query('begin');
      try {
        await client.query(sql);
        await client.query('insert into schema_migrations (name) values ($1)', [file]);
        await client.query('commit');
        console.log(`Applied ${file}`);
      } catch (err) {
        await client.query('rollback');
        throw err;
      }
    }
    console.log('Database is up to date');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
