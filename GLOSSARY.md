# InstaNews

A personal morning news service for one owner: it gathers news on their Topics, judges how much each story
matters to them, and delivers a short brief to their phone.

## Language

### Topics

**Topic**:
A subject the owner follows, such as Security or AI. A Topic has a name, its Sources, a Watch list, and a
one-line focus that tells the AI what matters. The owner edits Topics in the app.
_Avoid_: category, channel, feed group

### News

**Source**:
A publisher whose news InstaNews reads through an RSS or Atom feed the owner pasted (CISA's list is built in
for Security). A Source belongs to one Topic.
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
How urgent an Article is for its Topic. Security uses critical, high, medium, low or info; other Topics use
must-read, good-to-know or skip.
_Avoid_: priority, risk score

**Watch list**:
The owner's chosen entries, per Topic, naming the things that matter to them. Each entry has a name and one
or more match phrases (aliases), and the owner edits the list in the app.
_Avoid_: stack, filter, interests

**Watch match**:
An Article that names something on the Watch list; it is shown first and flagged.
_Avoid_: hit, alert

### Delivery

**Brief**:
The once-a-day message for one local day, with one section per Topic, each split into Act now and Worth
knowing.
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
