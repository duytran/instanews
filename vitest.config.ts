import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Tests run inside the Workers runtime (workerd) with a real local D1. The AI binding is left out of
// wrangler.test.jsonc on purpose: it is remote-only, so each test passes a fake one (see test/helpers/env.ts).
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.test.jsonc', environment: 'test' } })],
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
  },
});
