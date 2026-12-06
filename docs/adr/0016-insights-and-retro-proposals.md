# Agent insights, and retro as silent repo-edit proposals

- Status: Accepted
- Date: 2026-12-05

## Context

The retro (Phase 6, reworked in 22.2) runs only when clicked, always writes a note to `<brain>/retros/`, and files tickets for clusters, some carrying a diff for a repo's `CLAUDE.md` or `.claude/settings.json`. In practice the useful part (the diff) is buried in tickets and the note is written even when nothing is actionable, so the retro was not used. Separately, the logs record every tool call but not how big its result was, so there is no way to see which commands or file reads cost the most, which commands get blocked, or which risky commands agents attempt.

## Decision

- The log parser records an estimated token size for every tool result, the cost of that result staying in context for the rest of the run (cache-read price × later turns), and a risk class for shell commands. Pure aggregation lives in `core/domain/insights.ts` (shared with `kh insights`), served by an `insights` service.
- An Insights view in the Command Center shows the tables and live-updates from bus events, independent of the Command Center view being open.
- Retro runs automatically (after sessions end, and daily). It writes **no notes and no tickets**. Its only output is proposals: concrete diffs to a repo's `CLAUDE.md` or `.claude/settings.json` with evidence, applied or dismissed from the Insights view or `kh retro`. Nothing is applied without the user.

## Consequences

- Existing retro notes and retro-filed tickets stay as they are; no new ones are made. Retro ticket templates, note rendering and the retro nudge are removed.
- Token figures are estimates (chars/4); they rank causes, they are not billing.
- Re-ingest after the parse version bump costs one pass over retained transcripts (Claude keeps 30 days by default).
- Rejected: keeping tickets as an opt-in (two outputs for one finding), a note only when there are proposals (the Proposals tab replaces it), auto-applying rules (edits repos the user owns).
