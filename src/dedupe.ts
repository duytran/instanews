// Helpers for recognising the same story reported by two Sources.

const TRACKING = /^(utm_|fbclid$|gclid$|ref$)/i;

/** The Article URL without tracking noise, so the same page always has one spelling. */
export function canonicalUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hostname = u.hostname.replace(/^www\./, '');
    const s = u.toString();
    return u.pathname === '/' ? s : s.replace(/\/(\?|$)/, '$1');
  } catch {
    return raw;
  }
}

/** A title reduced to lowercase words, without a trailing " - Publisher" or " | Publisher". */
export function titleKey(title: string): string {
  return title.toLowerCase()
    .replace(/\s+[-–|]\s+[^-–|]{2,40}$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
