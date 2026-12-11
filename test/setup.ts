// Runs before every test file: gives each test a clean D1 with the real schema.sql applied.
import { env } from 'cloudflare:workers';
import { beforeEach } from 'vitest';
import schema from '../schema.sql?raw';

const statements = schema
  .replace(/--.*$/gm, '')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

beforeEach(async () => {
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
  await env.DB.batch(['items', 'digests', 'watch_entries', 'topics', 'sources', 'brief_sections'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});
