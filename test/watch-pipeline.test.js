import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker, { runStep } from '../src/index.js';
import { saveWatch } from '../src/watch-store.js';
import { makeEnv } from './helpers/env.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function rss(items) {
  const now = new Date().toUTCString();
  return `<rss><channel>${items.map(([title, desc, link]) =>
    `<item><title>${title}</title><link>${link}</link><pubDate>${now}</pubDate>
     <description>${desc}</description></item>`).join('')}</channel></rss>`;
}

test('collection flags Articles with the stored Watch list, by entry name', async () => {
  globalThis.fetch = async () => new Response(rss([
    ['Outage hits deploys', 'Status page at render.com is red', 'https://ex.com/1'],
    ['Browser render bug', 'A rendering glitch in a browser', 'https://ex.com/2'],
  ]));
  const env = makeEnv({
    WATCH_KEYWORDS: 'php',
    AI: { run: async () => ({ response: '[{"i":0,"summary":"S","severity":"high","tags":["x"]},{"i":1,"summary":"S","severity":"low","tags":["y"]}]' }) },
  });
  await saveWatch(env, [{ name: 'Render', aliases: ['render.com', 'render hosting'] }]);

  const r = await runStep(env, 0);

  assert.equal(r.added, 2);
  const { results } = await env.DB.prepare('SELECT url, watch_hit FROM items ORDER BY url').all();
  assert.deepEqual(results, [
    { url: 'https://ex.com/1', watch_hit: 'Render' },
    { url: 'https://ex.com/2', watch_hit: null },
  ]);
});

test('/api/digest reports the entry names as the watch list', async () => {
  const env = makeEnv();
  await saveWatch(env, [{ name: 'Render', aliases: ['render.com'] }, { name: 'Medusa', aliases: ['medusa'] }]);
  const res = await worker.fetch(new Request('http://x/api/digest'), env);
  assert.deepEqual((await res.json()).watch, ['Render', 'Medusa']);
});
