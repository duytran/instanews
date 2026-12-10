// A fake Worker env for tests. D1 is SQLite underneath, so the real schema.sql runs on node:sqlite.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const schema = readFileSync(join(import.meta.dirname, '../../schema.sql'), 'utf8');

type Row = Record<string, unknown>;

class Statement {
  private readonly sqlite: DatabaseSync;
  private readonly sql: string;
  private readonly params: SQLInputValue[];
  constructor(sqlite: DatabaseSync, sql: string, params: SQLInputValue[] = []) {
    this.sqlite = sqlite;
    this.sql = sql;
    this.params = params;
  }
  bind(...params: unknown[]): Statement { return new Statement(this.sqlite, this.sql, params as SQLInputValue[]); }
  async first(): Promise<Row | null> {
    const row = this.sqlite.prepare(this.sql).get(...this.params);
    return row ? { ...row } : null;
  }
  async all(): Promise<{ results: Row[] }> {
    return { results: this.sqlite.prepare(this.sql).all(...this.params).map((r) => ({ ...r })) };
  }
  async run(): Promise<{ success: true }> {
    this.sqlite.prepare(this.sql).run(...this.params);
    return { success: true };
  }
}

/** The part of D1 the Worker uses, over an in-memory SQLite database that has schema.sql applied. */
export function makeDb(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(schema);
  const fake = {
    prepare: (sql: string) => new Statement(sqlite, sql),
    // Like D1's batch: all statements or none.
    async batch(statements: Statement[]) {
      const out: { success: true }[] = [];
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
  // The fake only implements what the Worker calls, so it is cast once, here.
  return fake as unknown as D1Database;
}

export interface AiRequest {
  messages: { role: string; content: string }[];
}

/** A fake Workers AI binding that always answers `response`, recording each request in `seen`. */
export function aiReplying(response: string, seen?: AiRequest[]): Ai {
  const fake = {
    run: async (_model: string, request: AiRequest) => { seen?.push(request); return { response }; },
  };
  return fake as unknown as Ai;
}

/** A fake Workers AI binding whose every call throws. */
export function aiFailing(message = 'down'): Ai {
  const fake = { run: async () => { throw new Error(message); } };
  return fake as unknown as Ai;
}

export function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: makeDb(),
    AI: aiReplying(''),
    AI_MODEL: 'test-model',
    TZ_OFFSET_HOURS: '0',
    WATCH_KEYWORDS: '',
    SUMMARIES_PER_RUN: '18',
    APP_URL: '',
    ADMIN_TOKEN: 'secret',
    ...overrides,
  };
}
