# InstaNews

A personal morning security news service for one website owner: it gathers news, judges how much each
story matters to their site, and delivers a short brief to their phone.

## Language

### News

**Source**:
A publisher whose news InstaNews reads through a machine-readable feed.
_Avoid_: site, provider, channel

**Article**:
One news story taken from a Source, with its title, link, publish time and excerpt.
_Avoid_: item, story, post, entry

**Excerpt**:
The short text a Source publishes with an Article in its feed; the only body text InstaNews ever reads.
_Avoid_: content, body, full text

**Exploited CVE**:
A vulnerability on CISA's Known Exploited Vulnerabilities list, meaning attackers are using it now.
_Avoid_: KEV entry, zero-day

### Judgement

**Summary**:
A one or two sentence plain-English explanation of an Article written by the AI for a website owner.
_Avoid_: description, abstract

**Severity**:
How urgent an Article is for a typical website owner: critical, high, medium, low or info.
_Avoid_: priority, risk score

**Watch list**:
The owner's chosen entries naming the software their site runs on. Each entry has a name and one or more
match phrases (aliases), and the owner edits the list in the app.
_Avoid_: stack, filter, interests

**Watch match**:
An Article that names something on the Watch list; it is shown first and flagged.
_Avoid_: hit, alert

### Delivery

**Brief**:
The once-a-day message for one local day, split into Act now and Worth knowing.
_Avoid_: digest, newsletter, report

**Act now**:
The part of the Brief listing what the owner should patch or check today; may be "Nothing urgent."
_Avoid_: alerts, urgent section

**Worth knowing**:
The part of the Brief listing other important Articles that need no action.

**Morning run**:
The daily sequence that reads every Source, writes Summaries, and then produces the Brief.
_Avoid_: job, sync, crawl

**Share**:
The owner reposting an Article or the Brief elsewhere through their phone's share sheet.
_Avoid_: repost, publish
