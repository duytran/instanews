# 04: "My stack" screen in the app

**What to build:** From the app header the owner opens "My stack", a dialog listing their Watch list entries with name and match phrases. They can add, edit and remove entries and save from their phone. The first save asks for the admin token (the same one the refresh button uses, and remembered the same way). After saving, the dialog closes, the header shows the new list, and flags in the news list update. A hint explains whole-word matching and tells the owner to use specific phrases for names that are also common words (for example `render.com`, not `render`). Server-side errors show inside the dialog. The README documents the screen with Node.js, Render and Medusa style examples and tells existing deployments to re-run the database init once. The GLOSSARY's Watch list entry mentions names and aliases.

Spec: `docs/specs/2026-12-09-configurable-watch-list-design.md`. Plan: `docs/plans/2026-12-09-configurable-watch-list.md` (Task 5).

**Blocked by:** 03 (Watch list stored in D1, with an API).

**Status:** ready-for-agent

- [ ] The dialog opens with the current entries and phrases
- [ ] Adding `Render` with `render.com, render hosting` and saving updates the header subtitle and the flags; reopening shows it saved
- [ ] A wrong token shows an error, keeps the dialog open and clears the stored token
- [ ] Saving an empty list or a duplicate name shows the server's message in the dialog and keeps it open
- [ ] At a 375 px viewport the rows stack and nothing scrolls sideways; no console errors
- [ ] No new libraries or build step; the app's offline cache picks up the new code on existing installs
- [ ] README and GLOSSARY are updated as described
