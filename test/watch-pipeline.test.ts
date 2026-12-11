import { test, expect, afterEach } from 'vitest';
import { exports } from 'cloudflare:workers';
import { runStep } from '../src/index.ts';
import { saveTopics } from '../src/topics.ts';
import { aiReplying, makeEnv } from './helpers/env.ts';
import { rss, serveFeeds, restoreFetch } from './helpers/feeds.ts';

afterEach(restoreFetch);

async function topicWithWatch(env: Env): Promise<void> {
  await saveTopics(env, [{
    id: null, name: 'T', focus: '', sources: [{ name: 'S', url: 'https://ex.test/feed' }],
    watch: [{ name: 'Render', aliases: ['render.com', 'render hosting'] }, { name: 'Medusa', aliases: ['medusa'] }],
  }]);
}

test('collection flags Articles with the Topic\'s Watch list, by entry name', async () => {
  serveFeeds({ 'https://ex.test/feed': rss([
    ['Outage hits deploys', 'Status page at render.com is red', 'https://ex.com/1'],
    ['Browser render bug', 'A rendering glitch in a browser', 'https://ex.com/2'],
  ]) });
  const env = makeEnv({
    AI: aiReplying('[{"i":0,"summary":"S","severity":"must-read","tags":["x"]},{"i":1,"summary":"S","severity":"skip","tags":["y"]}]'),
  });
  await topicWithWatch(env);

  const r = await runStep(env, 'collect');

  expect(r.added).toBe(2);
  const { results } = await env.DB.prepare('SELECT url, watch_hit FROM items ORDER BY url').all();
  expect(results).toStrictEqual([
    { url: 'https://ex.com/1', watch_hit: 'Render' },
    { url: 'https://ex.com/2', watch_hit: null },
  ]);
});

test('/api/digest reports the Watch entry names of every Topic', async () => {
  const env = makeEnv();
  await topicWithWatch(env);
  const res = await exports.default.fetch(new Request('http://x/api/digest'));
  expect(((await res.json()) as { watch: string[] }).watch).toStrictEqual(['Render', 'Medusa']);
});
