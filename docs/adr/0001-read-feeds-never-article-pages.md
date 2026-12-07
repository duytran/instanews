# Read Source feeds, never article pages

Most security news sites block bots and AI readers on their article pages, so InstaNews collects
only from each Source's RSS/Atom feed (and CISA's KEV JSON), which publishers offer for machines on
purpose. The trade-off is that the AI sees only the Excerpt, not the full article; for deciding what
to patch this is enough, and the owner taps through for detail. Do not add page fetching or
scraping to "get more text": it would be blocked, fragile, and against the sites' intent.

## Considered Options

- **Fetch and parse article pages**: rejected; blocked by bot protection on most Sources.
- **Headless browser / scraping service**: rejected; not free, and still fights the sites' protection.
