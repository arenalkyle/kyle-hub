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

2. **Placement list**: typed objects `{ kind, x, y, w, h, facing }`; the footprint is `x..x+w-1`, `y..y+h-1`. Kinds: `plant bookshelf filing server cooler door bossDesk bossSeat drop desk chair stool standingDesk` plus v2 kinds (`sofa beanBag coffeeTable tv pingPong arcade foosball vending coffeeMachine fridge whiteboard reception rug copier printer crt tower corkBoard`, placeholder art until phase 24).
3. **Blocked mask** (derived): every tile of every placement is blocked except `door`, `drop`, `chair`, `stool` and `rug`; plus the `sealed` rects; plus everything outside the grid.

Also derived: `zones` (`boss open lounge games kitchen entrance`, `zoneAt(x, y)`), `desks`, `standing`, `pois` (access tile = walkable tile on the `+y` side of an item, facing `NE`; kinds `bookshelf filing server cooler vending coffee fridge`), `loungeSeats` (one per `sofa`/`beanBag` tile, with the direction the sitter faces), `pingPong` (table rect and the two player tiles at its ends), `plantSpots`, `furniture` (per-tile expansion of the placements, for the renderer).

### Desk facing

A `desk` placement is 2x1 with `facing: "NE" | "SW"`. `NE`: the seat is south of the desk (`(x, y + 1)`), the stool at `(x + 1, y + 1)`, and the sitter faces `NE`. `SW`: seat at `(x, y - 1)`, stool at `(x + 1, y - 1)`, sitter faces `SW`. `chair` and `stool` placements are derived from each desk. A pod of 2 is a `SW` desk on row `y` stacked on a `NE` desk on row `y + 1` (monitors meet in the middle); a pod of 4 is two such pairs side by side. `Desk` carries `facing`, `seatDir`, `seat` and `stool`; the sim takes the seat direction from `seatDir`.

### Room map (58x40)

`bigOffice()` in `layout.ts`. x grows to the lower right along the back wall, y to the lower left along the left wall. The back wall is `y = 0`.

| Zone | Rect (x, y, w, h) | Contents |
|---|---|---|
| boss office (`b` floor) | 0, 0, 12x9 | boss desk `(3,3) 1x3`, boss seat `(2,4)`, drop `(4,4)`, bookshelf `(4..7,0)`, filing, sofa `(7,7)`, plants. Glass partitions `partition` on the south edge `(0..11,9)` and east edge `(12,1..3)`, `(12,6..9)`, with a doorway at `(12,4..5)` on the drop row. Sealed: `0,0,3x9` (nothing west of the desk is reachable) |
| entrance | 24, 0, 14x8 | door `(30,0)` (spawn `(30,-1)`), reception desk `(32,3) 5x1`, rug, plants |
| back wall | y = 0 | whiteboard `(14,0)`, cork board `(19,0)`, filing `(22,0)`, server closet `(38..41,0)`, filing `(43,0)` |
| kitchenette (`t`) | 46, 0, 12x7 | coffee machine `(47,0)`, vending `(49,0) 2x1`, fridge `(52,0)`, cooler `(56,0)`, counter `(48,3) 4x1` |
| lounge (`c`, rug `r`) | 0, 10, 14x14 | two wall TVs `(2,11)`, `(8,11)` facing SW; sofas `(2,16)`, `(8,16)` facing NE (12 seats with 4 bean bags `(1|5|7|12, 19)`), coffee tables, cooler |
| games corner | 0, 24, 14x16 | ping-pong tables `(3,27)`, `(3,33)` (3x2, players at the ends), arcades `(11,25|27|29)`, foosball `(9,33)`, `(9,36)` |
| open plan | middle | 8 pods of 4 (32 desks) at x = 16, 24, 32, 40 and y = 14, 23: SW desk row on `y`, NE desk row on `y + 1`; 8 standing desks at `(16 + 2i, 34)`; overflow area `16,36,28x3` |
| old tech (east) | x 46..57, y 10..38 | copier, printers, filing, CRTs, beige towers, server rack `(47,24)`, boards |

Worker cap is 24 and intern cap 24, so desks and stools never run out; standing slots and overflow exist for smaller rooms (the sim takes an optional `layout` for tests).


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

### Camera and static layer (23.2)

- Default zoom: smallest whole zoom at which the room (`ROOM_W` x `ROOM_H` base px) is at least as wide as the canvas. Zoom steps: 0.5, 0.75, 1, 2..8; steps below "whole room visible" are not offered. Panning is clamped so the view stays inside the room (centred on an axis where the room is smaller). Stored camera (`kyle-hub:office-camera`) carries `ver` (`CAMERA_VERSION` = camera model + room size) and is ignored on mismatch.
- Floor, walls and doormat are baked once at base scale into an offscreen canvas (invalidated only if the layout changes; lighting is not baked in). Props stay depth-sorted entries with characters (a baked prop layer would break occlusion), but are built once, culled to the view, and use cached bitmaps. Evening pools are baked per brightness.
- Placeholder v2 kinds: `art/placeholder.ts` (`PLACEHOLDER_LOOKS`, `placeholderBitmap`).
- Preview flags: `?load=48` (24 workers + 24 interns), `?perf=1` (120 frames, average in the page title).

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

## Props, areas and frames (24.2)

- Prop art is generated by `art/propgen.ts` (kit boxes, no PNGs). `propArt(kind, w, h, wall)` returns a `SpriteArt`; `SpriteArt.areas` names drawable surfaces and `SpriteArt.points` named pixel lists, all relative to the sprite anchor (footprint centre on the floor). Areas are `{ x, y, w, h, skew }`: cell (i, j) is at `(sx + x + i, sy + y + j + floor(i * skew))` where (sx, sy) is the projected footprint centre (`areaPixel`). Names: `tv.screen`, `arcade.screen`, `crt.screen`, `whiteboard.score`, `corkBoard.board`; points: `corkBoard.notes` (one per sticky note), `server.leds` (dim LEDs painted in the art; the renderer blinks them, rate via `Ctx.ledRate`).
- Lounge seats (sofa, bean bag) are seat entries with back and front layers (`loungeSeatLayers`); all sitters whose tile belongs to the placement draw between the layers. Sitters are lifted by `seatZ - LOUNGE_SEAT_BASE`.
- Character poses: `sit-type`/`sit-idle` facing SW use the front-facing frames (`FR` view, unmirrored); `play` (frame 0/1 swing, paddle drawn by the renderer at the hand) and `drink` use SE/NE views and mirror for SW/NW.
- Name tags are laid out by `tags.ts` (greedy upward nudge, nearest-to-camera first, hidden after 3 nudges).

## Lounge and ambient (25.1)

- Phases `toLounge` / `lounging`. A seated worker with activity `idle` for 30 s picks a random free, reachable seat from `layout.loungeSeats` (boss-zone sofa excluded), walks there and sits as `sit-idle` facing the seat's `dir` (the TVs). No free seat: retries every 10 s, otherwise it stays at its desk.
- The desk stays reserved (`home` is kept); the seat is reserved from the moment the worker sets off. `working` or `needs-input` drops the seat and walks back to the desk. The "!" bubble follows the character wherever it is.
- Interns never lounge (they stay on their stool and follow their parent). A context end detaches a lounger like any worker: it delivers the paper to the boss drop and frees the seat.
- Ambient: the 60-120 s idle wander (desk or lounge seat) picks a cooler, plant, coffee machine, vending machine or fridge. Machines use the `drink` pose for 2.5 s, then the worker returns to the desk or the same lounge seat.
- Sim-only state: `Character.lounge`, `loungeAt`; no snapshot fields were added (renderer finds sitters by tile).

## Ping-pong, visitors and animated props (25.2)

- Phases `toMatch` / `playing`. Every 3-6 min (seeded sim RNG) the sim picks a free table and the two nearest eligible workers (phase `seated`/`lounging`, activity `idle`, attached, reachable; never interns); no pair or table: retry every 20 s. Both walk to `layout.pingPong[i].players[k].tile` (west end faces SE, east end NW), wait, then play 20-40 s once both are there. Loungers drop their seat (`lounge`, `wanderAt`). Afterwards both return to their (always reserved) desk; the lounge timer then re-applies.
- `working` / `needs-input` for either player, or its context ending, ends the match for both at once.
- `OfficeSim.startMatch(table?)` (table click): two eligible idle workers, else two visitors (`CharacterView.visitor`, name "Visitor", beige shirt, no name tag) spawn at the door, play and walk back out; they are not sessions and never count toward the worker cap. Returns false when that table is busy (or none is free).
- Snapshot: `matches: { table, players: [key, key], startedAt, endsAt }[]`, present only while both players are at the table.
- Renderer (`animated.ts`): ball rally from the match entry (650 ms per leg, one bounce on the receiver's half, over the net), drawn in the table's prop step. Arcade attract loop on `arcade.screen`, subtle CRT static on `crt.screen`; both are drawn per frame inside the prop entries (culled with the view, never baked). `renderer.setLedRate(rate)` scales server LED blinking (default 0.6); `mountOffice` returns `OfficeHandle { startMatch, setLedRate }`.
- Layout: the 24.2 old-tech clutter is regrouped into a print station, a CRT row on the south wall and a storage corner, with walkways left open.
- Preview: `?match=1` (or `2`) starts a match at that table immediately.
