import { test, expect, afterEach } from 'vitest';
import { exports } from 'cloudflare:workers';
import { runStep } from '../src/index.ts';
import { saveWatch } from '../src/watch-store.ts';
import { aiReplying, makeEnv } from './helpers/env.ts';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function rss(items: [title: string, description: string, link: string][]): string {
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
    AI: aiReplying('[{"i":0,"summary":"S","severity":"high","tags":["x"]},{"i":1,"summary":"S","severity":"low","tags":["y"]}]'),
  });
  await saveWatch(env, [{ name: 'Render', aliases: ['render.com', 'render hosting'] }]);

  const r = await runStep(env, 0);

  expect(r.added).toBe(2);
  const { results } = await env.DB.prepare('SELECT url, watch_hit FROM items ORDER BY url').all();
  expect(results).toStrictEqual([
    { url: 'https://ex.com/1', watch_hit: 'Render' },
    { url: 'https://ex.com/2', watch_hit: null },
  ]);
});

test('/api/digest reports the entry names as the watch list', async () => {
  const env = makeEnv();
  await saveWatch(env, [{ name: 'Render', aliases: ['render.com'] }, { name: 'Medusa', aliases: ['medusa'] }]);
  const res = await exports.default.fetch(new Request('http://x/api/digest'));
  expect(((await res.json()) as { watch: string[] }).watch).toStrictEqual(['Render', 'Medusa']);
});
