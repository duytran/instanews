// A fake Worker env for tests. D1 is SQLite underneath, so the real schema.sql runs on node:sqlite.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const schema = readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8');

class Statement {
  constructor(sqlite, sql, params = []) { this.sqlite = sqlite; this.sql = sql; this.params = params; }
  bind(...params) { return new Statement(this.sqlite, this.sql, params); }
  async first() {
    const row = this.sqlite.prepare(this.sql).get(...this.params);
    return row ? { ...row } : null;
  }
  async all() {
    return { results: this.sqlite.prepare(this.sql).all(...this.params).map((r) => ({ ...r })) };
  }
  async run() {
    this.sqlite.prepare(this.sql).run(...this.params);
    return { success: true };
  }
}

export function makeDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  return {
    sqlite,
    prepare: (sql) => new Statement(sqlite, sql),
    // Like D1's batch: all statements or none.
    async batch(statements) {
      const out = [];
      sqlite.exec('BEGIN');
      try {
        for (const s of statements) out.push(await s.run());
        sqlite.exec('COMMIT');
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
      return out;
    },
  };
}

export function makeEnv(overrides = {}) {
  return {
    DB: makeDb(),
    AI: { run: async () => ({ response: '' }) },
    AI_MODEL: 'test-model',
    TZ_OFFSET_HOURS: '0',
    WATCH_KEYWORDS: '',
    ADMIN_TOKEN: 'secret',
    ...overrides,
  };
}
