# Office v2 + Command Center declutter: plan

Status: **done** (phases 22–26 built 2026-12-05; manual checks pending in live Obsidian). Phases 22–26 in [PHASES.md](../PHASES.md). Builds on the Office backdrop (phases 20–21, [OFFICE-SPEC.md](OFFICE-SPEC.md), [ADR-0015](../adr/0015-backdrop-scenes.md)).

## Goal

The Command Center becomes the office. The room fills most of the screen on ultrawide (about 3200x1350 CSS px) and normal monitors, with enough floor to zoom and drag around. The office is busy and fun to click: desk pods, a nicer boss office, a lounge with TVs and sofas, a games corner with ping-pong, old-tech office props, and a richer floor. Characters lounge, get up to work and play ping-pong now and then. Most of the cards become small HUD pieces or objects in the room.

## What the user asked for (2026-12-05, from a screenshot of the current build)

1. The room is too small on screen. Fill more of the view, on both ultrawide and normal views, with room to zoom and pan.
2. The floor needs more detail. Ignore the props along the walls next to the boss.
3. A better boss desk and better worker desks. Group desks in pods of 4 (at least 2) facing each other.
4. More stuff around the office, including things you'd see in an old tech office. TVs and somewhere to sit.
5. A lounge off to the side where agents sit, then get up and go to work. Ping-pong tables with agents playing now and then.
6. Clickable objects that do something:
   - a worker opens its terminal
   - objects show live stats
   - the boss desk runs Retro
   - toys, plus anything else that fits.
7. Command Center cards:
   - remove **Recent runs** and **Open proposals**
   - make **Retro** much smaller and make it useful. It runs and creates a ticket, but the user isn't sure the ticket is useful.
   - move **Brain vitals** and **System** into the room as something interactive
   - shrink **Triage / Running / Needs attention / Queue** to small items over the room, or mostly remove them
   - work **Spend** into the room's design.
8. It should look interactive, not like a bland board.
9. Seated characters draw in front of their chair: the whole body shows over the chair instead of sitting in it.
10. Some objects look see-through: you can see the outline lines of neighbouring objects through them.
11. Agents must not walk behind the boss's desk.

## Design decisions (settled; change them only with the user)

- **Cards vs. backdrop.** The declutter applies when the Office backdrop is selected. With the Brain backdrop, keep the current cards, minus Recent runs and Open proposals, which are removed everywhere.
- **HUD.** One compact strip in the top-left corner over the room, made of pill chips: `Triage n`, `Running n`, `Needs you n` (accent colour when > 0), `Queue n`, `Spend $today`, `Retro`.
  - Each chip is clickable: Tickets, Terminal, the needs-attention session, the queue panel, the spend popover, and run Retro.
  - The large Needs attention list is removed. Its sessions show a "!" bubble in the room, and the HUD chip cycles through them on click.
- **Data access.** Spend, vitals, system and queue data come through hub services, never imports from `command-center` (module rule).
  - Check how `command-center/view.ts` gets them today: its `reader()` and the refresh data.
  - Move whatever is missing into a `core` service. Proposed: `ccData`, which returns snapshots and has `subscribe`. Register it in `command-center`, or in a small module if that's cleaner.
  - Record the choice in an ADR if it changes the module boundary.
- **The room** becomes two layers instead of one character grid:
  - A **floor map**: an ASCII grid of floor materials. Wood planks, carpet (lounge), tile (kitchenette), rugs as decals, the boss office's dark wood. Each material has 2–3 tile variants picked by a hash, for texture.
  - A **placement list**: typed objects `{ kind, x, y, w, h, facing }` for multi-tile furniture (desk pods, sofas, ping-pong table 2x3, TV wall, rugs).
  - A **blocked mask** derived from the two.
  - Keep `OFFICE-SPEC.md` as the source of truth and update its map section.
- **Desks have a facing.** A desk has `facing: "NE" | "SW"` (seat south of the desk facing NE, or seat north of it facing SW).
  - A pod of 4 is a 2x2 block of desk pairs: the back pair faces SW, the front pair faces NE, and the monitors meet in the middle.
  - A pod of 2 is one facing pair.
  - Seats, stools and the sim's seat direction come from the facing.
- **Room size.** About 56x40 tiles. Zones:
  - boss office in the back corner
  - open-plan pods in the middle (at least 6 pods of 4, i.e. 24+ desks; the worker cap is 24)
  - lounge on the left (sofas, coffee table, wall TVs, bean bags, rug)
  - games corner (2 ping-pong tables, arcade cabinet, foosball)
  - kitchenette (coffee machine, vending machine, fridge, water cooler)
  - "old tech" props scattered around: beige tower PCs, CRT monitors, fax/copier, dot-matrix printer, tangled cables, whiteboard, cork board with sticky notes, wall posters, rotary phone, overflowing in-tray, server closet behind glass
  - entrance with reception.
- **Camera.**
  - Default zoom: the smallest whole zoom at which the room is at least as wide as the canvas, so ultrawide fills edge to edge and the view still pans vertically.
  - Allow zooming out below 1x in fractional steps (0.5, 0.75), down to "whole room visible".
  - Clamp panning so the room never leaves the view entirely.
  - Keep localStorage persistence (`kyle-hub:office-camera`). Add a version field and reset when the room size changes.
- **Performance.**
  - Bake the static layer (floor, walls, static props) once per zoom into an offscreen canvas. Each frame draws only dynamic entries (characters, animated props, screens, hover outline).
  - Cull entries outside the view.
  - Target: 30 fps on the ultrawide with 24 workers and 24 interns. Keep `npm run check-size` under the limit (art is generated or ASCII, so no images).
- **Clicks vs. drags.**
  - A press that moves less than 5 CSS px is a click; more is a pan.
  - Hover shows a 1 px accent outline around the object's sprite (alpha mask) plus a pointer cursor, and a tooltip chip with the object's name.
- **Popovers** are DOM, not canvas.
  - One `kh-backdrop-popover` element anchored to the object's screen position. It follows the camera and is clamped to the view.
  - Styled with Obsidian CSS variables. It closes on Escape, an outside click, or panning far.
  - Charts reuse the Command Center's existing sparkline helpers if they can be imported through `core`; otherwise move them to `core`.

## Click map (the list to build)

| Object | Click does |
|---|---|
| Worker / intern | Focus that session's terminal tile (via the `sessions`/`launcher` services; find or add a `focus(sessionId)` on the term side). Hover: name, state, current ticket. |
| Boss | Popover: last retro, sessions since, **Run retro** button (same as the HUD chip). Paper stack = today's delivered papers. |
| Server rack (glass closet) | System popover: CPU, RAM, GPU load/memory/temp/power with sparklines (content of today's System card). LED blink speed follows CPU load. |
| Whiteboard / bookshelf | Brain vitals popover: score, Docs/Scripts/Skills/Agents counts, notes read, writes, searches, active agents (today's Brain vitals card). The whiteboard shows the score in pixel font in the room. |
| Wall TVs (lounge) | Spend: the TV screen draws the 30-day spend sparkline live in the room. The popover has today / 7d / 30d and the per-account usage from `usage`. |
| Queue cork board | Triage / Queue / Needs attention counts as sticky notes in the room. Click opens the Tickets view. |
| Door / reception bell | Start a new session (launcher service, same as the queue launch button). Confirm first in the popover. |
| Light switch | Toggle day / evening lighting (overrides the theme for the office only). Persist it. |
| Ping-pong table | Start a match now: two idle characters walk over, or two "visitor" NPCs if nobody is idle. |
| Arcade cabinet | Screen lights up with an attract loop. A click shows a tiny high-score popover (sessions closed today = "score"). |
| Vending / coffee machine | Drops a snack / pours a cup (short animation), plus a one-line quip about today's spend. |
| Plants | Rustle animation. |
| Radiator / desk lamp / CRT | Small idle animation toggles (lamp on/off, CRT static). |

## Visual bugs in the current build (fix in 24.1 / 23.1)

- **Seated characters sit in front of the chair.** Today the chair and the character are separate depth entries keyed on footprint centre, and the character (`pri: 1`) always draws after the chair at an equal key.
  - Fix: split each chair or sofa sprite into a **back layer** (seat and backrest behind the body) and a **front layer** (armrests and the front of the seat that cover the hips and legs). Draw back layer → character → front layer as one grouped entry while the seat is occupied.
  - For NE-facing seats the backrest is in front of the body (camera side). For SW-facing seats (`sit-front`) the backrest is behind it.
  - The desk also needs to cover the legs of a character seated at a north-side desk.
  - Add a render test that checks the order of draws for an occupied seat.
- **Objects look see-through, showing neighbours' outline lines.** Two likely causes; check both:
  1. **Depth sort for multi-tile objects.** The current key is `x + y` of the footprint centre, which is wrong for 2- and 3-tile objects: a 2x1 desk can sort behind a 1x1 prop that is in front of its far end. Replace it with an iso sort over footprints: A draws before B if A's max x ≤ B's min x or A's max y ≤ B's min y, then topological order, with the old key as a tie-break.
  2. **Outlines drawn outside the sprite's own footprint.** `deskgen`'s silhouette outline adds a 1 px ring outside the box, and the ASCII art has `o` pixels hanging past the footprint, so they land over neighbours drawn later. Keep outlines inside each sprite's own silhouette.
  - Also check there are no partly transparent palette entries (`#rrggbbaa`) on solid objects, and that the evening `multiply` / `lighter` passes don't add halos. Check by eye in the preview with objects packed tight (pods) at 3x zoom.
- **Agents walk behind the boss's desk.** Tiles `x = 0..1, y = 1..3` (between the back wall and the boss desk, around the boss seat) are walkable today.
  - In the v2 layout the boss office is its own zone. Everything behind the boss desk is blocked for pathing.
  - The only reachable tile is the drop point in front of the desk. Deliverers path to it and back out through the office door.
  - Add a layout test that no walkable tile lies behind the boss desk, and a sim test that wandering and deliveries never step there.

## Character behaviour additions (core/domain sim)

- **Lounge.**
  - Idle sessions (activity `idle`) for more than ~30 s walk to a free lounge seat (sofa or bean bag) and sit facing the TV.
  - On `working` or `needs-input` they get up and walk back to their desk. The "!" bubble shows wherever they are.
  - A session's desk stays reserved while it lounges.
- **Ping-pong.**
  - Every 3–6 min, if two characters are idle, they walk to a table and play 20–40 s. The rally (ball arc) is drawn by the renderer from a `match` entry in the snapshot.
  - A new `working` event ends the match early.
  - The table click starts one at once.
- **Ambient.** Coffee / vending trips while idle (replacing some cooler wanders), and an occasional TV-watching pose on the sofa.
- **New poses.** `sit-front` (sitting facing SW, for north-side desk seats and sofas), `play` (paddle swing, 2 frames), `drink`. The character art currently has views `SE` and `NE` only. Sitting facing SW needs a front-facing seated frame whose lower body the desk hides. Draw it.
- Keep the sim pure and deterministic: seeded RNG, injected clock. Every new behaviour gets unit tests in the existing harness style (`sim.test.ts`).

## Retro (the user: "it makes a ticket but I'm not sure it's useful")

Retro runs: `term/retro/run.ts` detects clusters in run logs and files `finding` tickets.

Decided in 22.2 (grilled with the user; implemented):

1. **Purpose.** Turn repeat agent mistakes into rules first; cost and time are a short secondary section.
2. **Retro note on every run**: `<Brain folder>/retros/YYYY-MM-DD-HHmm.md` in the vault the retro ran for (Brain folder = the brain setting). Frontmatter `type: retro`, window, runs, cost. Fixed sections: Summary, Repeat offenders (top 5: command, count, stderr excerpt, run ids), Cost outliers (top 3), Suggestions (top 3, linking the ticket if filed), Noise (one line). The path is exposed as `RetroStatus.lastNote` for the boss popover (26.2).
3. **Tickets only when actionable**: a repeated-error ticket is filed only when the LLM (`llm.ts`, Haiku, daily cap, home profile) drafts a concrete **Proposed rule**. LLM off, failing, capped or answering NONE: the cluster goes to Suggestions, no ticket. Body: failing command, up to 3 evidence excerpts with run id, count and window, Proposed rule, link to the note. An open ticket with the same fingerprint (`retro:<signature>`) is updated (counts and evidence between `retro:start`/`retro:end` markers) plus a "Seen again" comment. Permission/sequence/startup proposals (they carry a diff) and user-correction findings keep their old flow; outliers no longer file tickets.
4. **Clustering**: Bash errors cluster by the failing command prefix (`npm test`, `git push`) plus the stderr excerpt (`err:Bash:cmd=<prefix>:<text>`). The log parser now stores `cmdNorm` on error records and skips a leading `Exit code N` line. A cluster with no command and only an exit code is Noise and never a ticket.
5. **Ingestion**: retro runs `logs.ingest` itself first. The default profile went stale because nothing ingested: the scheduled `kh maintain` task was never installed (`kh schedule install --yes`) and the kyle-hook was not registered, so only ticket-launched runs and the brief/usage views ingested. With no new runs the retro reports "No new runs since <date>" and writes nothing.
6. **Trigger stays manual**: the HUD chip shows `Retro N new` (accent from `nudgeAt`) and the running/done/error states; the boss popover (26.2) will link `lastNote`.

## Phases

Each sub-phase is about half a context of work, has one sub-agent, and is one Linear ticket under a new parent ("Office v2"). Build, test and lint pass, then deploy, commit and push after every sub-phase (CLAUDE.md). The preview (`npm run office:preview`) is checked by eye after every art or render sub-phase, with a screenshot attached to the ticket. Model per the global CLAUDE.md: **Sonnet** for sim, hit-testing, layout model and cross-module work; **Haiku** for CSS/HUD and contained art passes. Escalate to Sonnet via `HANDOFF.md`.

### Phase 22 — Command Center declutter + Retro

- **22.1 HUD and card removal** (Haiku)
  - Remove Recent runs and Open proposals everywhere.
  - With the Office backdrop: hide the Triage/Running/Needs attention/Queue cards, the Needs attention list, Brain vitals, System, the Spend strip and the Retro card. Add the HUD chip strip (`kh-command-center-hud-`).
  - The Brain backdrop keeps its cards.
  - Tests for which cards show per backdrop; update `scripts/cdp-command-center-smoke.mjs`.
- **22.2 Retro usefulness** (Opus grilling, then Sonnet)
  - Done: retro note, actionable-only tickets, command-based clustering, ingest-before-detect (see the Retro section).
  - Retro chip in the HUD with running/done/error states and an "N new" nudge.

### Phase 23 — Office v2 model + camera

- **23.1 Layout model** (Sonnet)
  - Floor-material map + placement list + derived blocked mask, multi-tile footprints, desk facing (seat side, sit direction), zones, lounge seats, ping-pong spots, POIs.
  - Rewrite `layout.ts` and its tests; keep `Layout`'s existing fields so `sim.ts` changes stay small.
  - Boss office zone: block everything behind the boss desk; only the drop point is reachable (tests).
  - Spec update.
- **23.2 Big room + camera + static-layer cache** (Sonnet)
  - The ~56x40 map with all zones (placeholder art allowed for new kinds: coloured iso boxes from `deskgen`'s box helper).
  - Sim seating for both desk facings. Fit-to-width default zoom, fractional zoom-out, camera versioning, static layer bake, view culling.
  - Frame-time check with 48 characters.

### Phase 24 — Office v2 art

- **24.1 Desks, boss office, floor, render fixes** (Sonnet)
  - Render fixes first: footprint-based iso depth sort, chair back/front layers with grouped seated draws, outlines kept inside each sprite (see "Visual bugs").
  - Generalise `art/deskgen.ts` into an iso prop kit (boxes, panels, screens, cylinders-as-octagons).
  - Desk pods for both facings: back-of-monitor view for SW desks, cable trays, desk dividers between facing desks.
  - Executive boss desk (L-shape, leather chair, nameplate, phone, lamp).
  - Floor materials with variants, rugs, boss office carpet, skirting boards, wall posters and windows with blinds.
- **24.2 Props + new character frames** (Sonnet)
  - Sofas, bean bags, coffee table, wall TVs, ping-pong table + paddles + ball, arcade, foosball, kitchenette set, reception desk.
  - Old-tech props: beige tower, CRT, copier, dot-matrix, rotary phone, cork board, whiteboard, glass server closet.
  - Character frames `sit-front`, `play`, `drink`. Art tests (dimensions, palette slots).

### Phase 25 — Office life

- **25.1 Lounge** (Sonnet): idle → lounge seat, get up on work/needs-input, desk reserved, TV watching, coffee/vending trips. Sim tests.
- **25.2 Ping-pong + ambient** (Sonnet): matches (scheduler, pairing, early end, click-to-start hook), `match` in the snapshot, renderer ball arc, animated props (arcade attract, CRT static, server LED speed input).

### Phase 26 — Interactivity

- **26.1 Hit-testing, hover, popovers, worker click** (Sonnet)
  - Per-frame hit list from the drawn entries (sprite rect + alpha mask, depth order).
  - Click/drag threshold, hover outline + tooltip, the DOM popover component.
  - Worker/intern → focus terminal (add the term-side `focus` if missing).
  - Toys (light switch, plants, lamps, vending, coffee, arcade, ping-pong click).
- **26.2 Live data in the room** (Sonnet)
  - The `ccData` service (or equivalent).
  - Popovers for servers (System), whiteboard/bookshelf (Brain vitals), TV (Spend + usage), cork board (queue counts → Tickets), boss (Retro), door (new session, confirm).
  - In-room displays: TV sparkline, whiteboard score, sticky-note counts, server LED speed.
  - MANUAL-CHECKS section for v2.

Order: 22.1 → 23.1 → 23.2 → 24.1 → 24.2 → 25.1 → 25.2 → 26.1 → 26.2, with 22.2 any time after 22.1 (it needs the user for grilling). 26.2 depends on 22.1's HUD and on the data service.

## Risks / open questions for the planner

- Front-facing seated character frames are the largest art cost. If they read badly, the fallback is SW-facing seats shown from the back (rotate the pod 90° so all seats face NE or NW).
- Ultrawide at dpr 1.0–1.25 means a 3200–4000 px wide canvas. The static-layer cache is required, not optional.
- Moving Brain vitals/System into popovers hides at-a-glance numbers. Keep the in-room displays (whiteboard score, LED speed, TV sparkline) so the room still shows them.
- `term`'s focus-a-session API: confirm what exists before 26.1 (`sessions` service, sidebar row click handler).
- The light-switch override and the theme's dark mode: decide which wins after a theme change (proposal: the switch wins until Obsidian restarts).
