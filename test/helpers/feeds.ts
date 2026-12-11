// Fake RSS feeds for tests: fetch answers from a url -> body map, anything else is a 404.
const realFetch = globalThis.fetch;

export function rss(items: [title: string, description: string, link: string][]): string {
  const now = new Date().toUTCString();
  return `<rss><channel>${items.map(([title, desc, link]) =>
    `<item><title>${title}</title><link>${link}</link><pubDate>${now}</pubDate>
     <description>${desc}</description></item>`).join('')}</channel></rss>`;
}

export function serveFeeds(feeds: Record<string, string>): void {
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = feeds[url];
    return body === undefined ? new Response('not found', { status: 404 }) : new Response(body);
  };
}

export function restoreFetch(): void {
  globalThis.fetch = realFetch;
}
