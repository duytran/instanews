# Run entirely on Cloudflare's free plan

The service must cost $0, so it is one Cloudflare Worker using D1 for storage, Workers AI for
Summaries and the Brief, Cron Triggers for the Morning run, and Workers static assets for the PWA.
This ties the code to Cloudflare bindings (D1, AI, scheduled handler) and caps it to the free
limits: 10 ms CPU per run, 10,000 AI neurons per day, 5 cron triggers per account. Any new feature
must fit those limits; paid models or services are out unless this decision is revisited.

## Considered Options

- **A VPS with cron and an LLM API**: rejected; costs money and needs upkeep.
- **GitHub Actions + a paid LLM API**: rejected; AI calls are not free.
