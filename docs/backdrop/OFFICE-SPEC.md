# Office backdrop: spec

Decisions are in [ADR-0015](../adr/0015-backdrop-scenes.md); phases in [PHASES.md](../PHASES.md) (20.1–21.2). This file is the build reference. Where it is silent, pick the simplest thing that fits and note it in the sub-phase commit.

## Coordinates

- Floor grid: 18 columns (x, 0..17) by 12 rows (y, 0..11). Tile centre of `(x, y)` is `(x + 0.5, y + 0.5)`; character positions are floats in tile units.
- Isometric projection (base pixels): tile width `TW = 32`, height `TH = 16`. `screen(x, y) = { sx: (x - y) * TW / 2, sy: (x + y) * TH / 2 }`, plus a fixed origin so the whole room is on-canvas.
- Directions (4, iso): `+x` = `SE` (down-right), `-x` = `NW` (up-left), `+y` = `SW` (down-left), `-y` = `NE` (up-right). Sprites are drawn facing `SE` (front) and `NE` (back); `SW` = mirrored `SE`, `NW` = mirrored `NE`.
- Back walls run along the `y = 0` edge (right back wall) and the `x = 0` edge (left back wall), about 3 tiles tall. Front edges have no wall (cutaway).

## Room map

The room is two layers plus a derived mask (`src/core/domain/office/layout.ts`, `buildLayout(spec)`):

1. **Floor layer**: an ASCII grid of floor materials, one glyph per tile. Each material has 3 tile variants picked by a deterministic hash of `(x, y)` (`floorVariant`).

   | Glyph | Material |
   |---|---|
   | `.` | wood planks |
   | `c` | lounge carpet |
   | `t` | kitchenette tile |
   | `b` | boss-office dark wood |
   | `r` | rug (decal area) |

2. **Placement list**: typed objects `{ kind, x, y, w, h, facing }`; the footprint is `x..x+w-1`, `y..y+h-1`. Kinds: `plant bookshelf filing server cooler door bossDesk bossSeat drop desk chair stool standingDesk` plus v2 kinds (`sofa beanBag coffeeTable tv pingPong arcade foosball vending coffeeMachine fridge whiteboard reception rug`, placeholder art until phase 24).
3. **Blocked mask** (derived): every tile of every placement is blocked except `door`, `drop`, `chair`, `stool` and `rug`; plus the `sealed` rects; plus everything outside the grid.

Also derived: `zones` (`boss open lounge games kitchen entrance`, `zoneAt(x, y)`), `desks`, `standing`, `pois` (access tile = walkable tile on the `+y` side of an item, facing `NE`; kinds `bookshelf filing server cooler vending coffee fridge`), `loungeSeats` (one per `sofa`/`beanBag` tile, with the direction the sitter faces), `pingPong` (table rect and the two player tiles at its ends), `plantSpots`, `furniture` (per-tile expansion of the placements, for the renderer).

### Desk facing

A `desk` placement is 2x1 with `facing: "NE" | "SW"`. `NE`: the seat is south of the desk (`(x, y + 1)`), the stool at `(x + 1, y + 1)`, and the sitter faces `NE`. `SW`: seat at `(x, y - 1)`, stool at `(x + 1, y - 1)`, sitter faces `SW`. `chair` and `stool` placements are derived from each desk. A pod of 2 is a `SW` desk on row `y` stacked on a `NE` desk on row `y + 1` (monitors meet in the middle); a pod of 4 is two such pairs side by side. `Desk` carries `facing`, `seatDir`, `seat` and `stool`; the sim takes the seat direction from `seatDir`.

### Current room (32x20, to be replaced by the 56x40 map in 23.2)

```
    x 01234567890123456789012345678901
y0    PKKKK.FF..P.....D.....P.RRRR.W.P
y1    ..B.............................
y2    .bBM............................
y3    ..B.............................
y4    ................................
y5    ................................
y6    s.......dd...dd...dd...dd...dd..
y7    s.......wi...wi...wi...wi...wi..
y8    s...............................
y9    s...............................
y10   s...............................
y11   s.......dd...dd...dd...dd...dd..
y12   s.......wi...wi...wi...wi...wi..
y13   s...............................
y14   ................................
y15   ................................
y16   ........dd...dd...dd...dd...dd..
y17   ........wi...wi...wi...wi...wi..
y18   ................................
y19   P.......P.......P.......P......P
```

This picture is documentation of the placements in `currentOffice()` (plants `P`, bookshelves `K` as one 4x1, filing `F` 2x1, servers `R` 4x1, cooler `W`, door `D`, boss desk `B` 1x3 at `(2, 1)`, boss seat `b`, drop `M`, `dd` desks facing `NE` with `w` chair and `i` stool derived, standing desks `s`). Floor: boss wood at `x 0..4, y 1..3`, kitchen tile at `x 28..30, y 1..2`, wood elsewhere.

- Desks in reading order (rows `y = 6, 11, 16`, columns `x = 8, 13, 18, 23, 28`) are worker desks 0..14. Seat of desk `(x, y)` is `(x, y + 1)`; its intern stool is `(x + 1, y + 1)`.
- Standing slots 0..7: desks `(0, 6..13)`, stand tiles `(1, 6..13)`. Floor overflow stands in `x = 2..5, y = 4..14`.
- Points of interest: bookshelves `(3,1) (4,1)` (the access tile `(1,1)` is sealed), filing `(6,1) (7,1)`, servers `(24,1) .. (27,1)`, cooler `(29,1)`. Plants are decoration only.
- **Boss office**: the boss sits at `(1, 2)`; the rect `x 0..1, y 1..3` behind the desk is `sealed` (blocked for pathing). The only reachable tile is the drop point `(3, 2)` in front of the desk; deliverers path to it and back out. Tests: no walkable tile behind the boss desk (flood fill from the drop point), and the sim never steps there while wandering or delivering.
- Walls get a couple of windows and a wall clock (decoration).

## Domain (`src/core/domain/office/`, pure, no DOM)

- `layout.ts`: `buildLayout(spec)` turns a floor map plus placement list into `Layout` (see "Room map"). Tests pin counts, the boss-office seal and the multi-tile/facing rules.
- `path.ts`: 4-neighbour A* over walkable tiles; returns tile list; deterministic tie-breaking. Start/end may be on a seat/stool tile even if others treat it as blocked.
- `appearance.ts`: `appearanceOf(id: string, paneColor?: string)` -> `{ outfit: 0..7, skin: 0..4, hairStyle: 0..3, hairColor: 0..5, shirt?: string }` via a stable string hash (FNV-1a). `shirt` = pane colour when given.
  - Outfits: 0 hoodie, 1 flannel, 2 sweater vest + shirt, 3 lab coat, 4 t-shirt + jeans, 5 polo + khakis, 6 cardigan, 7 overalls. Boss is separate: navy suit, white shirt, red tie.
- `sim.ts`: `class OfficeSim` (or state + reducer). Deterministic: seeded RNG (mulberry32) from the character id; time comes only from `tick(nowMs)`.

### Inputs

```ts
contextStarted(e: { id: string; name: string; color?: string; seeded?: boolean }): void   // id = terminal session id
contextEnded(e: { id: string }): void                                                    // idempotent
setActivity(e: { id: string; activity: "working" | "idle" | "needs-input" }): void
access(e: { id: string; kind: "read" | "write" | "search" }): void                       // id may be an intern id
subagentStarted(e: { id: string; parentId: string; name?: string }): void
subagentEnded(e: { id: string }): void
tick(nowMs: number): void
snapshot(): OfficeSnapshot
```

### Character

`{ id, role: "worker" | "intern", parentId?, name, look, pos {x,y}, dir, path, phase, pose, carrying, bubble?: "!", activity, seat?: SeatRef }`.

- Phases: `arriving` (door -> tour) -> `toSeat` -> `seated` <-> `trip` (to a POI, pause, back) -> `delivering` (to target, hand-over pause) -> `leaving` (to door, then removed).
- Poses for the renderer: `walk` (frame from distance travelled), `sit-type`, `sit-idle`, `stand`, `hand-over`. `carrying` adds the paper.
- Speeds: worker 2.5 tiles/s, intern 3 tiles/s. Pauses: tour stop 0.8 s, trip 1.5 s, hand-over 1.2 s.

### Rules

1. **Arrive**: spawn at `(12.5, -0.5)`, walk onto the door, then tour 1–2 stops (cooler and/or a server tile, chosen by the RNG), then the seat. Seat choice: first free worker desk 0..7, else first free standing slot, else stand at a random free floor tile near the standing desks. `seeded: true` = placed on the seat already, phase `seated`.
2. **Seated pose**: `working` -> `sit-type`; `idle` -> `sit-idle`; `needs-input` -> `sit-idle` + `bubble: "!"`. Standing slots use `stand` instead of sitting (`sit-type` still animates arms).
3. **Trips**: `access` read -> nearest bookshelf, search -> nearest filing cabinet, only when seated and at least 8 s since the last trip; write -> no trip (renderer may flash the monitor). A trip already running is not interrupted by another access.
4. **Idle wander**: seated and `idle` for 60–120 s (RNG) -> walk to the cooler or a plant-adjacent tile and back.
5. **Context end** (`contextEnded`): the character is detached (its map key becomes `id + "#" + n`, so a new `contextStarted` with the same id makes a new character), frees its seat, sets `carrying`, walks to the drop point `M`, faces `NW`, `hand-over` for 1.2 s, increments `papers`, sets `boss.receivingUntil`, then walks to the door and is removed. A context end during arrival goes straight to delivering.
6. **Interns**: `subagentStarted` -> intern arrives like a worker, sits on its parent's stool (else any free stool, else standing overflow). `subagentEnded` -> stands, turns `NW` toward the parent, `hand-over` 1.2 s (no paper count), then leaves. If the parent is gone, deliver to `M` like a worker (counts). When a worker detaches, its seated interns keep working.
7. **Boss**: always at `b`, pose `type`, or `receive` while `nowMs < boss.receivingUntil`.
8. **Papers**: `papers` counts deliveries for the current local day (`dayKey(nowMs)` injected or `new Date(nowMs)` local date); resets when the day changes. Stack height on the desk = `min(papers, 12)`.
9. **Caps**: at most 24 workers and 24 interns; extra `contextStarted`/`subagentStarted` are ignored until there is room.
10. Characters may overlap; no collision avoidance.

### Snapshot

`{ boss: { pose, papers }, chars: Array<{ id, role, name, look, x, y, dir, pose, frame, carrying, bubble? }>, tick: nowMs }`, sorted by depth (`x + y`, then `x`). `frame` = walk frame index 0..3 from distance travelled (one frame per 0.25 tile), typing frame 0..1 at 4 Hz.

## Art and renderer (`src/modules/backdrop/office/`)

- `pixel.ts`: `sprite(rows: string, palette: Record<string, string>)` -> `{ w, h, px: Uint32Array }`; `.` is transparent. `bake(sprite, flip?)` -> cached canvas. Character sprites use **slot letters** recoloured per look: `s` skin, `S` skin shade, `h` hair, `H` hair shade, `t` top, `T` top shade, `u` top accent (tie, logo, collar), `b` bottoms, `B` bottoms shade, `k` shoes, `e` eyes, `p` paper, `o` outline. Outfit overlays (hood, lab coat tails, overalls straps) are extra small sprites drawn over the base.
- Characters: worker about 14x24 px, intern about 11x19 px (same slots). Frames per facing (`SE`, `NE`): walk x4, sit-type x2, sit-idle x1, stand x1, hand-over x1 (SE/NW only). Boss: suit sprite set, sit-type x2 and receive x1, facing `SE`.
- Furniture and tiles in the same style: wood floor tile (2 tones, subtle checker), wall segments with skirting and windows, door frame, desk with monitor (screen glow, 2 frames of scrolling code lines while its seat is typing), boss desk with a larger monitor, nameplate "BOSS" and the paper stack, office chair, stool, standing desk, bookshelf with coloured spines, filing cabinet, server rack (LEDs, 2 frames), water cooler, plants, wall clock.
- Palette: fixed, warm (oak floor, cream walls, teal and green accents). Dark mode = "evening": a navy multiply tint over everything, then monitor glows and LEDs drawn again on top so they read as lights.
- Renderer: base canvas sized to the room plus margin; integer scale `max(1, floor(min(W / baseW, H / baseH)))`, centred, letterbox filled with the floor's darkest tone (falls back to fractional scale < 1 for tiny views). `imageSmoothingEnabled = false`. Draw order: floor, back walls, then furniture + characters depth-sorted together, then name tags and bubbles on top.
- Name tags: a bitmap 3x5 or 5x7 pixel font (A–Z, 0–9, `- _ . #`), upper-cased, max 12 chars, on a dark rounded plate above the head; toggleable.
- Bubble `!`: a small white speech bubble with a red `!`, bobbing.
- Never interactive: the canvas has `pointer-events: none`.

## Preview (`npm run office:preview`)

`scripts/office-preview.mjs` bundles `src/modules/backdrop/office/preview.ts` with esbuild into one self-contained `dist-preview/office-preview.html` (git-ignored). It runs the real sim + renderer with a scripted loop: two seeded workers typing; a worker arrives and tours; reads and searches cause trips; an intern spawns beside a worker and later hands over; a worker shows `!`; a worker's context ends (delivers to the boss, leaves) and a new one arrives in the same pane id; repeat with random names forever. URL query `?dark=1` and `?names=0` toggle evening lighting and tags.

## Integration (21.x)

- Events added to `HubEvents`:
  - `"agent:context-started": { sessionId: string; claudeSessionId?: string; source?: string }` (hook `SessionStart`, `source` = startup/resume/clear/compact)
  - `"agent:context-ended": { sessionId: string; claudeSessionId?: string; reason?: string }` (hook `SessionEnd`)
  - `"agent:turn-finished": { sessionId: string; claudeSessionId?: string }` (hook `Stop`)
  - Emitted by term next to `brain:access` (`hook-logs.ts` / `main.ts`), only for top-level sessions (not sub-agent payloads). `SessionStart` with `source: "compact"` is **not** a new context (no event).
- Office scene mapping: `agent:context-started` -> `contextStarted` (name = `sessions.get(id)?.title`, color = pane colour); `agent:context-ended` and `session:ended` -> `contextEnded`; `sessions.onState` -> `setActivity` (`working` -> working, `needs-input` -> needs-input, else idle); `subagent:started/ended` -> intern; `brain:access` -> `access` (id = `sessionId`; that is the sub-agent id when `parentSessionId` is set). On mount, seed every `sessions.list()` entry with `kind === "claude"` and `state !== "exited"`.
- Backdrop service (in `core/services.ts`):

```ts
export interface SceneHandle { dispose(): void }
export interface BackdropScene { id: string; label: string; available(): boolean; mount(el: HTMLElement): SceneHandle }
export interface BackdropService {
  scenes(): BackdropScene[];        // available ones only
  selected(): string;               // falls back to the first available
  select(id: string): Promise<void>;
  cycle(): Promise<void>;
  onChange(cb: () => void): () => void;
}
```

- Settings (`backdrop` module): `scene: "brain" | "office"` (default `brain`), `office.nameTags: boolean` (default true). Settings tab: dropdown + toggle. Command `backdrop-cycle`: "Command center: cycle backdrop".
- Command Center: when the `backdrop` service exists it mounts `selected()` into the existing backdrop host and remounts on `onChange`; the brain popover/icon and `highlight` only act when the mounted scene is `brain` (get the `BrainHandle` from `brainView` through the adapter, or hide the controls). When the service is absent, keep today's direct `brainView` mount.
- FPS: the shared setting (`display:fps-changed`, `normalizeFps`); stop the loop while `document.hidden` or the host is not visible.
