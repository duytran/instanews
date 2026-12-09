# Issue tracker: GitHub

Issues for this repo live on GitHub: `duytran/instanews` (use the `gh` CLI).

## Conventions

- Specs live in `docs/specs/`, implementation plans in `docs/plans/`.
- One issue per ticket, created in dependency order (blockers first) with the `ready-for-agent` label.
- Each issue has a "Blocked by" section listing the blocking issues as `#N`.
- Triage state is a label (see `triage-labels.md`).
- The first round of tickets is also kept as markdown under `.scratch/app-improvements/issues/`; the GitHub issues are the source of truth from now on (`01` = #1, `02` = #2, `03` = #3, `04` = #4).
- The original spec at `.scratch/morning-security-brief/spec.md` stays where it is.

## When a skill says "publish to the issue tracker"

`gh issue create --repo duytran/instanews --title … --body … --label ready-for-agent`

## When a skill says "fetch the relevant ticket"

`gh issue view <number> --repo duytran/instanews --comments`
