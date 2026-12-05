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
