// Test env: the real local D1 from the Workers runtime (schema applied in test/setup.ts) plus a fake AI.
import { env } from 'cloudflare:workers';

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
    DB: env.DB,
    AI: aiReplying(''),
    AI_MODEL: 'test-model',
    TZ_OFFSET_HOURS: '0',
    WATCH_KEYWORDS: '',
    SUMMARIES_PER_RUN: '18',
    MAX_TOPICS: '5',
    APP_URL: '',
    ADMIN_TOKEN: 'secret',
    ...overrides,
  };
}

/** Narrows a value that a test needs, failing with a clear message when it is missing. */
export function present<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`expected ${what} to be present`);
  return value;
}
