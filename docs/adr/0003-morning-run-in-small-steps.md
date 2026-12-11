# Split the Morning run into one-Source steps

The free plan allows only 10 ms of CPU per Worker run, which a full Morning run (8 Sources, parsing,
AI calls) could exceed. So the run is split into steps: a cron fires every 5 minutes from
22:00–22:55 UTC and each tick collects one Source and summarizes pending Articles; a separate
23:00 UTC cron writes the Brief. The on-demand refresh in the app calls the same steps one by one.
This looks over-engineered next to "one cron that does everything", but it is deliberate.

## Consequences

- CISA's KEV file (~2 MB) is not parsed whole: only the first ~120 KB is streamed, relying on CISA
  listing the newest entries first. If CISA changes that order, new Exploited CVEs will be missed.
- The Brief cron is matched by its exact string, so changing the Brief's time means changing the code too.
- AI work is batched (several Articles per call) to keep each step short and within subrequest limits.
- **Amended 2026-12-11 (ADR 0006):** collection ticks run every 2 minutes (`*/2 22 * * *`) and each tick
  collects the next Source not yet collected today, chosen from D1, not from the cron minute.
