// Pure helpers for the Brief's citations, e.g. "Patch Apache now (#12)" where 12 is an Article id.
// Imported by the Worker (src/) and by the PWA (public/app.js): no DOM, no Worker APIs.

// A citation plus the space before it. Tolerates extras the model may add, e.g. "(#3, #4)".
const MARK = /\s*\(#(\d+)[^)]*\)/g;

/** One bullet -> its text without any citation, and the id of the first citation (or null). */
export function splitCitation(line) {
  const first = /\(#(\d+)[^)]*\)/.exec(line);
  return { text: line.replace(MARK, '').trim(), id: first ? Number(first[1]) : null };
}

/** Keeps at most one citation per line, only if its id is in `known`; it is moved to the line's end. */
export function keepKnownCitations(body, known) {
  return body.split('\n').map((line) => {
    const ids = [];
    const stripped = line.replace(MARK, (_, n) => { ids.push(Number(n)); return ''; }).trimEnd();
    const id = ids.find((n) => known.has(n));
    return id === undefined ? stripped : `${stripped} (#${id})`;
  }).join('\n');
}

/** Replaces each citation with the Article's url (for Telegram and Share); unknown ids are removed. */
export function citationsToUrls(body, urlById) {
  return body.replace(MARK, (_, n) => {
    const url = urlById.get(Number(n));
    return url ? ` ${url}` : '';
  });
}

/** Brief text -> sections of lines: [{ title, lines: [{ text, id }] }]. */
export function parseBrief(body) {
  const sections = [];
  let cur = null;
  for (let line of body.replace(/\*\*/g, '').split('\n')) {
    line = line.trim();
    if (!line) continue;
    const head = line.match(/^#*\s*(ACT NOW|WORTH KNOWING)\s*:?\s*(.*)$/i);
    if (head) {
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
