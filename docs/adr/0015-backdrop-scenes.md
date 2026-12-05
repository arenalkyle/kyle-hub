# Command Center backdrops: a scene registry, with a pixel-art Office scene

- Status: Accepted
- Date: 2026-12-04

## Context

The Command Center draws the 3D brain (`brainView`) full-view behind its cards. The user wants other looks for that backdrop, starting with an isometric pixel-art office: every Claude context is a worker who walks in, works at a desk, walks a paper to the user's desk (the boss, in a suit) when the context ends, and leaves. More looks may follow, so "office" must not be the umbrella name. The `brain` module owns much more than the view (gaps, conventions, lessons, promote, toasts), so renaming it was rejected.

## Decision

- New module `backdrop` (`src/modules/backdrop/`) publishes a `backdrop` service: a registry of scenes (`{ id, label, mount(el) }`), the selected scene id (setting), `select`/`cycle`, and change notification. It ships two scenes: `brain` (a thin adapter over the `brainView` service, available only while the brain module is on) and `office`. The Command Center mounts the selected scene; brain-only controls (brain menu, highlight) apply only while `brain` is mounted. With the backdrop module off, the Command Center behaves as before (brain directly).
- The Office is Canvas 2D, not WebGL: sprites are ASCII-art strings plus palette maps in TypeScript, drawn at a low base resolution and scaled with smoothing off. No binary assets, no asset pipeline, a few KB in `main.js`.
- The office simulation (room layout, A* pathing, character state machine, deterministic looks) is pure and lives in `src/core/domain/office/`, unit-tested; the renderer only draws a snapshot.
- A character is one Claude **context**, not one turn and not one pane. The term module emits `agent:context-started` / `agent:context-ended` from the `SessionStart` / `SessionEnd` hooks (so `/clear` ends one character and starts the next) and `agent:turn-finished` from `Stop`. Characters are keyed by terminal session id; a departing character is detached so the next context in the same pane gets a fresh one. Sub-agents are smaller interns who sit beside their parent and hand their paper to the parent.
- The scene is decorative and never interactive: `pointer-events: none`.

## Consequences

- Future looks are new scenes in the backdrop module; the Command Center does not change.
- Three new bus events; the hook already reports `SessionStart`, `SessionEnd` and `Stop`, so no hook change.
- A session that started before Obsidian loaded is seeded straight into a seat (no walk-in), and its first visible paper is on its next context end.
- Rejected: three.js for the office (heavier, WebGL fails in some setups the office should survive), PNG sprite sheets (needs asset loading beside the single `main.js`), one character per turn (a paper every turn is noise).

## Amendment (2026-12-05, Phase 26.1): the office is interactive

The last decision bullet ("decorative, `pointer-events: none`") no longer holds for the Office. The canvas already took drag and wheel, and 26.1 adds hover and click.

- **Coexistence with the Command Center.** The canvas sits in the backdrop host (z-index 0). The scroll layer above it stays `pointer-events: none` except for the cards, tiles and HUD chips (`auto`), so those stay on top and clickable; every other pixel reaches the canvas. The office tooltip chip and popover (`kh-backdrop-tip`, `kh-backdrop-popover`) live inside the host, so a HUD chip or card covers them where they overlap.
- **Clicks vs. drags.** A press that moves under 5 CSS px is a click; more is a pan (a pan also closes a popover). Hover outlines the sprite's alpha mask; hit-testing walks the sprites drawn in the last frame, front-most opaque pixel first.
- **Cross-module.** A worker click calls the existing `sessions.focus(id)` through `hub.services.get("sessions")` (interns focus their parent's session); the backdrop still imports only `core`. The sim (`core/domain/office`) stays pure; the only change there is `CharacterView.parentId`.
- **Light switch.** The wall switch overrides the theme for the office only and wins until Obsidian restarts: it is held in module memory (survives remounts and theme changes), never persisted.
- The brain scene is unchanged.

## Amendment 2 (2026-12-05, Phase 26.2): live data through a `ccData` core service

The office shows Command Center numbers (system, brain vitals, spend, usage, queue, retro). `backdrop` must not import `command-center`, and the numbers are already refreshed there (reader, sensor sampler, live vault events).

- **Decision.** `core` owns the shapes (`core/domain/ccData.ts`: `CcSnapshot`, `CcDataService { snapshot, subscribe, runRetro }`) and the pure sparkline helpers (`core/domain/spark.ts`, moved out of `command-center/model.ts`, which re-exports `sparklinePath`). `command-center` registers `ccData` (`createCcDataStore`) and its view publishes what it already refreshes: no second poll. A part is absent while its module is off; `snapshot()` is always safe to call. Backdrop reads it through `hub.services.get("ccData")` and degrades to "off or no data yet" popovers and blank displays when it is missing.
- **What it carries.** System with 60-sample histories (CPU, RAM, GPU), brain vitals, spend (today/7d/30d and the 30-day series), per-account usage rows, queue counts, retro status (last retro, sessions since, `lastNote`, run state), and sessions closed today (counted from `session:ended`, reset per local day). `runRetro()` calls the view's retro action, so the HUD chip, the Retro card and the boss popover share one run state.
- **Lifetime.** Data exists while the Command Center view is open, which is also the only time the office is mounted. Nothing publishes when it is closed.
- **Actions stay in the scene.** The Tickets view opens through `hub.nav`, a retro note through the workspace, and a new session through the `sessions` service (the `launcher` service only starts tickets, so "Launch <queue head>" uses it); each behind a confirm step in the popover.
- Rejected: a second sampler or log reader inside backdrop (double polling, a module boundary leak); importing command-center types into backdrop (breaks the ESLint rule).
