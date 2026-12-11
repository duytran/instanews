# A Topic is the unit of configuration

InstaNews started as a security-only app with Sources hard-coded in `src/feeds.ts`. The owner wants
AI news too, and more Topics later, without code changes. So a **Topic** (name, Sources, Watch list,
and a one-line focus the AI ranks by) is stored in D1 and edited in the app. Security is just the
first Topic. The Brief has one section per Topic.

Rejected: one global Watch list and one global Source list (cannot tell which Source belongs to which
subject, so ranking and the Brief cannot be per subject); a Brief per Topic with tabs (more taps to
read one morning's news); Google News queries as Sources (headline-only text; any such query is still
an RSS URL, so the owner can paste one later).

## Consequences

- Every Article, Source and Watch entry belongs to a Topic.
- Topic count is capped by the `MAX_TOPICS` var to protect the free-plan AI budget.
- Starter Topics are seeded in code the first time the `topics` table is empty.
- Sources are RSS/Atom only, plus the built-in CISA list (extends ADR 0001).
