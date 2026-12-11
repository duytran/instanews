// Runs before every test file: builds the database from migrations/ (the same files the live database
// uses), then gives each test empty tables.
import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

beforeEach(async () => {
  await env.DB.batch(
    ['items', 'digests', 'watch_entries', 'topics', 'sources', 'brief_sections'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
});
