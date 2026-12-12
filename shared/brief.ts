// Pure helpers for the Brief's citations, e.g. "Patch Apache now (#12)" where 12 is an Article id.
// Imported by the Worker (src/) and by the PWA (web/app.ts): no DOM, no Worker APIs.

export interface BriefLine {
  text: string;
  id: number | null;
}

export interface BriefSection {
  title: string;
  lines: BriefLine[];
}

// A citation plus the space before it. Tolerates extras the model may add, e.g. "(#3, #4)".
const MARK = /\s*\(#(\d+)[^)]*\)/g;

/** Every Article id the Brief text cites. */
export function citedIds(body: string): number[] {
  return [...body.matchAll(/\(#(\d+)[^)]*\)/g)].map((m) => Number(m[1]));
}

/** One bullet -> its text without any citation, and the id of the first citation (or null). */
export function splitCitation(line: string): BriefLine {
  const first = /\(#(\d+)[^)]*\)/.exec(line);
  return { text: line.replace(MARK, '').trim(), id: first?.[1] ? Number(first[1]) : null };
}

/** Keeps at most one citation per line, only if its id is in `known`; it is moved to the line's end. */
export function keepKnownCitations(body: string, known: ReadonlySet<number>): string {
  return body.split('\n').map((line) => {
    const ids: number[] = [];
    const stripped = line.replace(MARK, (_match, n: string) => { ids.push(Number(n)); return ''; }).trimEnd();
    const id = ids.find((n) => known.has(n));
    return id === undefined ? stripped : `${stripped} (#${id})`;
  }).join('\n');
}

/** Replaces each citation with the Article's url (for Telegram and Share); unknown ids are removed. */
export function citationsToUrls(body: string, urlById: ReadonlyMap<number, string>): string {
  return body.replace(MARK, (_match, n: string) => {
    const url = urlById.get(Number(n));
    return url ? ` ${url}` : '';
  });
}

/** Brief text -> sections of lines: [{ title, lines: [{ text, id }] }]. */
export function parseBrief(body: string): BriefSection[] {
  const sections: BriefSection[] = [];
  let cur: BriefSection | null = null;
  for (const raw of body.replace(/\*\*/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const head = line.match(/^#*\s*(ACT NOW|WORTH KNOWING)\s*:?\s*(.*)$/i);
    if (head?.[1] !== undefined) {
      cur = { title: head[1].toUpperCase(), lines: [] };
      sections.push(cur);
      if (head[2]) cur.lines.push(splitCitation(head[2]));
      continue;
    }
    if (!cur) { cur = { title: 'BRIEF', lines: [] }; sections.push(cur); }
    cur.lines.push(splitCitation(line.replace(/^[-*•]\s*/, '').replace(/^(\[[^\]]*\]\s*)+/, '')));
  }
  return sections;
}
