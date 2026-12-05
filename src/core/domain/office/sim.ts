import { appearanceOf, fnv1a, type Look } from "./appearance";
import { OFFICE_LAYOUT, type Dir, type Layout, type LoungeSeat, type Poi, type PoiKind } from "./layout";
import { findPath, type Tile } from "./path";
import { mulberry32 } from "./rng";

export type { Dir } from "./layout";
export type Role = "worker" | "intern";
export type Activity = "working" | "idle" | "needs-input";
export type CharPose = "walk" | "sit-type" | "sit-idle" | "stand" | "hand-over" | "play" | "drink";
export type BossPose = "type" | "receive";
export type Phase = "arriving" | "toSeat" | "seated" | "trip" | "toLounge" | "lounging" | "delivering" | "leaving" | "toMatch" | "playing" | "ambient";
export type SeatKind = "desk" | "stool" | "standing" | "overflow";
export interface SeatRef {
  kind: SeatKind;
  index: number;
}
export interface Vec {
  x: number;
  y: number;
}

export interface ContextStartedEvent {
  id: string;
  name: string;
  color?: string;
  seeded?: boolean;
}
export interface SubagentStartedEvent {
  id: string;
  parentId: string;
  name?: string;
}
export interface AccessEvent {
  id: string;
  kind: "read" | "write" | "search";
}

export interface CharacterView {
  key: string;
  id: string;
  role: Role;
  name: string;
  look: Look;
  x: number;
  y: number;
  dir: Dir;
  pose: CharPose;
  frame: number;
  carrying: boolean;
  bubble?: "!" | undefined;
  /** A ping-pong visitor (not a session): drawn without a name tag. */
  visitor?: boolean;
  /** Interns: the parent session's id (the one whose terminal tile a click focuses). */
  parentId?: string;
}

/** A ping-pong match in progress (both players at the table); the renderer draws the rally from it. */
export interface MatchView {
  /** Index into `layout.pingPong`. */
  table: number;
  /** `CharacterView.key` of the two players: west end first. */
  players: [string, string];
  startedAt: number;
  endsAt: number;
}

export interface OfficeSnapshot {
  boss: { pose: BossPose; papers: number };
  chars: CharacterView[];
  matches: MatchView[];
  tick: number;
}

export interface OfficeOptions {
  /** Local day key for the daily paper reset; defaults to the local date of `nowMs`. */
  dayKey?: (nowMs: number) => string;
  /** Room to simulate; defaults to the shipped office (tests pass small rooms). */
  layout?: Layout;
  /**
   * Ambient visitors: this many non-session people who are placed in the room on the first tick and then keep using
   * the lounge, arcades, foosball, kitchenette, cooler and ping-pong tables on their own. Default 0 (tests).
   */
  ambient?: number;
}

const CAP = 24;
const COOLDOWN_MS = 8000;
/** An idle worker heads for a free lounge seat after this long. */
const LOUNGE_AFTER_S = 30;
/** Retry delay when no lounge seat was free. */
const LOUNGE_RETRY_S = 10;
const DRINK_S = 2.5;
const WANDER_MIN_S = 60;
const WANDER_SPAN_S = 60;
const TOUR_PAUSE_S = 0.8;
const TRIP_PAUSE_S = 1.5;
const HANDOVER_S = 1.2;
const WORKER_SPEED = 2.5;
const INTERN_SPEED = 3;
const MAX_DT_S = 1;
/** Ping-pong: a match is tried every 3-6 min (retried every 20 s when nobody or no table is free) and lasts 20-40 s. */
const MATCH_EVERY_MIN_S = 180;
const MATCH_EVERY_SPAN_S = 180;
const MATCH_RETRY_S = 20;
const MATCH_MIN_S = 20;
const MATCH_SPAN_S = 20;
const VISITOR_SHIRT = "#c9c3b1";
/** With an ambient crowd, ping-pong starts every 30-80 s (and the first match a few seconds in). */
const AMBIENT_MATCH_MIN_S = 30;
const AMBIENT_MATCH_SPAN_S = 50;
const AMBIENT_FIRST_MATCH_S = 4;
const AMBIENT_SHIRTS = ["#4f8fbf", "#b5483a", "#6d8b4a", "#8a6fb5", "#e4a45c", "#3fa6a0", "#c06c84", "#7a8a99"];

type AmbientKind = "lounge" | "arcade" | "foosball" | "drink" | "cooler" | "plant";
/** How often an ambient visitor picks each kind of activity (relative), and how long it stays (min, span in s). */
const AMBIENT: Record<AmbientKind, { weight: number; min: number; span: number }> = {
  lounge: { weight: 5, min: 40, span: 70 },
  arcade: { weight: 3, min: 20, span: 30 },
  foosball: { weight: 2, min: 20, span: 25 },
  drink: { weight: 2, min: 4, span: 4 },
  cooler: { weight: 1, min: 4, span: 4 },
  plant: { weight: 1, min: 3, span: 3 },
};

interface Home {
  tile: Tile;
  dir: Dir;
  seat: SeatRef;
}

type Step =
  | { k: "goto"; to: Tile; path?: Vec[] }
  | { k: "sleep"; left: number }
  | { k: "do"; run: () => void };

interface Character {
  key: string;
  id: string;
  role: Role;
  parentId?: string;
  parent?: Character;
  name: string;
  look: Look;
  pos: Vec;
  dir: Dir;
  phase: Phase;
  pose: CharPose;
  carrying: boolean;
  bubble?: "!" | undefined;
  activity: Activity;
  home?: Home;
  steps: Step[];
  dist: number;
  speed: number;
  rng: () => number;
  lastTripAt: number;
  wanderAt?: number;
  /** Lounge seat held by this worker (reserved from the moment it sets off until it gets up). */
  lounge?: LoungeSeat;
  loungeAt?: number;
  visitor?: boolean;
  /** Ambient visitor: never leaves; cycles through activities. */
  ambient?: boolean;
  /** Ambient: claimed spot key (one visitor per machine) and what it is doing there. */
  spot?: string;
  doing?: AmbientKind;
  lastDoing?: AmbientKind;
}

interface Match {
  table: number;
  players: [Character, Character];
  durMs: number;
  startedAt?: number;
  endsAt?: number;
}

const centre = (t: Tile): Vec => ({ x: t.x + 0.5, y: t.y + 0.5 });
const same = (a: Tile, b: Tile): boolean => a.x === b.x && a.y === b.y;
const goto = (to: Tile): Step => ({ k: "goto", to });
const run = (fn: () => void): Step => ({ k: "do", run: fn });
const pause = (c: Character, secs: number, pose: CharPose): Step[] => [
  run(() => {
    c.pose = pose;
  }),
  { k: "sleep", left: secs },
];
const dirOf = (dx: number, dy: number): Dir =>
  Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "SE" : "NW") : dy >= 0 ? "SW" : "NE";
const localDayKey = (nowMs: number): string => {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

/**
 * Office simulation: one worker per Claude context, interns for sub-agents, and
 * the boss. Pure: time enters only through tick(nowMs).
 */
export class OfficeSim {
  private readonly chars = new Map<string, Character>();
  private readonly layout: Layout;
  private readonly dayKey: (nowMs: number) => string;
  private now = 0;
  private last: number | undefined;
  private detachCount = 0;
  private day: string | undefined;
  private papersToday = 0;
  private receivingUntil = -Infinity;
  private matches: Match[] = [];
  private nextMatchAt: number | undefined;
  private visitors = 0;
  private readonly rng = mulberry32(0x5eed);
  private readonly ambientCount: number;
  private ambientSpawned = false;

  constructor(opts: OfficeOptions = {}) {
    this.dayKey = opts.dayKey ?? localDayKey;
    this.layout = opts.layout ?? OFFICE_LAYOUT;
    this.ambientCount = Math.max(0, Math.floor(opts.ambient ?? 0));
  }

  contextStarted(e: ContextStartedEvent): void {
    const old = this.chars.get(e.id);
    if (old?.role === "worker") this.detach(old);
    if (this.countRole("worker") >= CAP) return;
    const c = this.create(e.id, "worker", e.name, e.color);
    if (e.seeded) {
      const home = this.workerHome(c);
      c.home = home;
      c.pos = centre(home.tile);
      c.dir = home.dir;
      c.phase = "seated";
    } else {
      c.steps = this.arrivalSteps(c);
    }
    this.chars.set(c.key, c);
  }

  contextEnded(e: { id: string }): void {
    const c = this.chars.get(e.id);
    if (c?.role === "worker") this.detach(c);
  }

  setActivity(e: { id: string; activity: Activity }): void {
    const c = this.chars.get(e.id);
    if (!c) return;
    c.activity = e.activity;
    c.bubble = e.activity === "needs-input" && c.phase !== "leaving" ? "!" : undefined;
    if (e.activity !== "idle") {
      const m = this.matchOf(c);
      if (m) this.endMatch(m);
    }
    if (e.activity !== "idle" && c.lounge) this.leaveLounge(c);
  }

  access(e: AccessEvent): void {
    const c = this.chars.get(e.id);
    if (!c || e.kind === "write" || c.phase !== "seated" || !c.home) return;
    if (this.now - c.lastTripAt < COOLDOWN_MS) return;
    const kind: PoiKind = e.kind === "read" ? "bookshelf" : "filing";
    const poi = this.nearestPoi(kind, c.home.tile);
    if (!poi) return;
    c.lastTripAt = this.now;
    this.startTrip(c, poi.tile, poi.dir);
  }

  subagentStarted(e: SubagentStartedEvent): void {
    if (this.chars.has(e.id) || this.countRole("intern") >= CAP) return;
    const parent = this.chars.get(e.parentId);
    const c = this.create(e.id, "intern", e.name ?? e.id, undefined);
    c.parentId = e.parentId;
    c.parent = parent?.role === "worker" ? parent : undefined;
    c.steps = this.arrivalSteps(c);
    this.chars.set(c.key, c);
  }

  subagentEnded(e: { id: string }): void {
    const c = this.chars.get(e.id);
    if (c?.role !== "intern" || c.phase === "leaving" || c.phase === "delivering") return;
    const standUp = run(() => {
      c.home = undefined;
      c.dir = "NW";
    });
    c.bubble = undefined;
    if (this.attachedParent(c)) {
      c.phase = "leaving";
      c.steps = [standUp, ...pause(c, HANDOVER_S, "hand-over"), goto(this.layout.spawn), this.removeStep(c)];
    } else {
      c.phase = "delivering";
      c.carrying = true;
      c.steps = [standUp, ...this.deliverSteps(c)];
    }
  }

  tick(nowMs: number): void {
    const dt = this.last === undefined ? 0 : Math.min(MAX_DT_S, Math.max(0, (nowMs - this.last) / 1000));
    this.last = nowMs;
    this.now = nowMs;
    this.rollDay(nowMs);
    if (!this.ambientSpawned) this.spawnAmbient();
    for (const c of [...this.chars.values()]) this.advance(c, dt);
    for (const c of this.chars.values()) {
      if (c.phase === "seated") c.pose = this.restingPose(c);
      if (c.phase === "lounging") c.pose = "sit-idle";
      if (c.phase === "ambient" && (c.doing === "arcade" || c.doing === "foosball") && c.steps[0]?.k === "sleep") {
        // button mashing / rod spinning: alternate the reach and stand frames
        c.pose = Math.floor((this.now + (fnv1a(c.key) % 300)) / 320) % 2 === 0 ? "hand-over" : "stand";
      }
      this.goLounge(c);
      this.wander(c);
    }
    this.runMatches();
  }

  /**
   * Starts a ping-pong match at once (the table click). With two eligible idle workers they walk over; otherwise two
   * visitors walk in from the door. `table` defaults to a free one. Returns false when the table is taken.
   */
  startMatch(table?: number): boolean {
    return this.begin(table, true);
  }

  snapshot(): OfficeSnapshot {
    const chars: CharacterView[] = [...this.chars.values()].map((c) => ({
      key: c.key,
      id: c.id,
      role: c.role,
      name: c.name,
      look: c.look,
      x: c.pos.x,
      y: c.pos.y,
      dir: c.dir,
      pose: c.pose,
      frame: this.frameOf(c),
      carrying: c.carrying,
      bubble: c.bubble,
      ...(c.visitor ? { visitor: true } : {}),
      ...(c.parentId ? { parentId: c.parentId } : {}),
    }));
    chars.sort((a, b) => a.x + a.y - (b.x + b.y) || a.x - b.x);
    return {
      boss: { pose: this.now < this.receivingUntil ? "receive" : "type", papers: this.papersToday },
      chars,
      matches: this.matches.flatMap((m): MatchView[] =>
        m.startedAt === undefined || m.endsAt === undefined
          ? []
          : [{ table: m.table, players: [m.players[0].key, m.players[1].key], startedAt: m.startedAt, endsAt: m.endsAt }],
      ),
      tick: this.now,
    };
  }

  // --- lifecycle helpers ---

  private create(id: string, role: Role, name: string, shirt: string | undefined): Character {
    return {
      key: id,
      id,
      role,
      name,
      look: appearanceOf(id, shirt),
      pos: centre(this.layout.spawn),
      dir: "NE",
      phase: "arriving",
      pose: "walk",
      carrying: false,
      activity: role === "intern" ? "working" : "idle",
      steps: [],
      dist: 0,
      speed: role === "intern" ? INTERN_SPEED : WORKER_SPEED,
      rng: mulberry32(fnv1a(id)),
      lastTripAt: -Infinity,
    };
  }

  /** Detach a worker: it keeps walking under a new key and leaves with a paper. */
  private detach(c: Character): void {
    const m = this.matchOf(c);
    if (m) this.endMatch(m);
    this.chars.delete(c.key);
    this.detachCount += 1;
    c.key = `${c.id}#${this.detachCount}`;
    this.chars.set(c.key, c);
    c.home = undefined;
    c.lounge = undefined;
    c.bubble = undefined;
    c.carrying = true;
    c.phase = "delivering";
    c.steps = this.deliverSteps(c);
  }

  private deliverSteps(c: Character): Step[] {
    return [
      goto(this.layout.drop),
      run(() => {
        c.dir = "NW";
        this.receivingUntil = this.now + HANDOVER_S * 1000;
      }),
      ...pause(c, HANDOVER_S, "hand-over"),
      run(() => this.deliver(c)),
      goto(this.layout.spawn),
      this.removeStep(c),
    ];
  }

  private deliver(c: Character): void {
    this.rollDay(this.now);
    this.papersToday += 1;
    c.carrying = false;
  }

  private removeStep(c: Character): Step {
    return run(() => {
      if (this.chars.get(c.key) === c) this.chars.delete(c.key);
    });
  }

  private arrivalSteps(c: Character): Step[] {
    const stops = this.layout.pois.filter((p) => p.kind === "cooler" || p.kind === "server").map((p) => p.tile);
    const steps: Step[] = [goto(this.layout.door)];
    const count = 1 + Math.floor(c.rng() * 2);
    for (let i = 0; i < count && stops.length > 0; i++) {
      const stop = stops[Math.floor(c.rng() * stops.length)];
      if (stop) steps.push(goto(stop), ...pause(c, TOUR_PAUSE_S, "stand"));
    }
    steps.push(run(() => this.toSeat(c)));
    return steps;
  }

  private toSeat(c: Character): void {
    const home = c.role === "intern" ? this.internHome(c) : this.workerHome(c);
    c.home = home;
    c.phase = "toSeat";
    c.steps.unshift(goto(home.tile), run(() => this.sit(c)));
  }

  private sit(c: Character): void {
    c.phase = "seated";
    if (c.home) c.dir = c.home.dir;
  }

  // --- seating ---

  private isFree(tile: Tile): boolean {
    for (const o of this.chars.values()) if (o.home && same(o.home.tile, tile)) return false;
    return true;
  }

  private attachedParent(c: Character): Character | undefined {
    const p = c.parent;
    return p && p.key === p.id && this.chars.get(p.key) === p ? p : undefined;
  }

  private workerHome(c: Character): Home {
    const desk = this.layout.desks.find((d) => this.isFree(d.seat));
    if (desk) return { tile: desk.seat, dir: desk.seatDir, seat: { kind: "desk", index: desk.index } };
    return this.standingHome(c);
  }

  private internHome(c: Character): Home {
    const parent = this.attachedParent(c);
    const own = parent?.home?.seat.kind === "desk" ? this.layout.desks[parent.home.seat.index] : undefined;
    const stool = own && this.isFree(own.stool) ? own : this.layout.desks.find((d) => this.isFree(d.stool));
    if (stool) return { tile: stool.stool, dir: stool.seatDir, seat: { kind: "stool", index: stool.index } };
    return this.standingHome(c);
  }

  private standingHome(c: Character): Home {
    const slot = this.layout.standing.find((s) => this.isFree(s.stand));
    if (slot) return { tile: slot.stand, dir: "NW", seat: { kind: "standing", index: slot.index } };
    return { tile: this.overflowTile(c), dir: "NW", seat: { kind: "overflow", index: 0 } };
  }

  private overflowTile(c: Character): Tile {
    const area = this.layout.overflow;
    const free = area.filter((t) => this.isFree(t));
    const pool = free.length > 0 ? free : area;
    return pool[Math.floor(c.rng() * pool.length)] ?? this.layout.door;
  }

  private restingPose(c: Character): CharPose {
    const typing = c.activity === "working";
    const standing = c.home?.seat.kind === "standing" || c.home?.seat.kind === "overflow";
    if (standing) return typing ? "sit-type" : "stand";
    return typing ? "sit-type" : "sit-idle";
  }

  // --- trips and wandering ---

  private nearestPoi(kind: PoiKind, from: Tile): Poi | undefined {
    let best: Poi | undefined;
    let bestD = Infinity;
    for (const p of this.layout.pois) {
      if (p.kind !== kind) continue;
      const d = Math.abs(p.tile.x - from.x) + Math.abs(p.tile.y - from.y);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private startTrip(c: Character, target: Tile, dir: Dir, pose: CharPose = "stand", secs = TRIP_PAUSE_S): void {
    const home = c.home;
    if (!home) return;
    const seat = c.lounge;
    c.phase = "trip";
    c.steps = [
      goto(target),
      run(() => {
        c.dir = dir;
      }),
      ...pause(c, secs, pose),
      ...(seat ? [goto(seat.tile), run(() => this.sitLounge(c))] : [goto(home.tile), run(() => this.sit(c))]),
    ];
  }

  // --- lounge ---

  private sitLounge(c: Character): void {
    if (!c.lounge) return;
    c.phase = "lounging";
    c.dir = c.lounge.dir;
    c.pose = "sit-idle";
  }

  private loungeFree(seat: LoungeSeat): boolean {
    for (const o of this.chars.values()) if (o.lounge && same(o.lounge.tile, seat.tile)) return false;
    return true;
  }

  /** Idle workers (not interns) at their desk for LOUNGE_AFTER_S walk to a free, reachable lounge seat. */
  private goLounge(c: Character): void {
    if (c.phase !== "seated" || c.activity !== "idle" || c.role !== "worker" || !c.home) {
      c.loungeAt = undefined;
      return;
    }
    if (c.loungeAt === undefined) c.loungeAt = this.now + LOUNGE_AFTER_S * 1000;
    if (this.now < c.loungeAt) return;
    const from = c.home.tile;
    const free = this.layout.loungeSeats.filter((s) => this.layout.zoneAt(s.tile.x, s.tile.y)?.kind !== "boss" && this.loungeFree(s));
    let seat: LoungeSeat | undefined;
    while (free.length > 0 && !seat) {
      const [cand] = free.splice(Math.floor(c.rng() * free.length), 1);
      if (cand && findPath(from, cand.tile, (t) => !this.layout.blocked(t.x, t.y))) seat = cand;
    }
    if (!seat) {
      c.loungeAt = this.now + LOUNGE_RETRY_S * 1000;
      return;
    }
    c.loungeAt = undefined;
    c.wanderAt = undefined;
    c.lounge = seat;
    c.phase = "toLounge";
    c.steps = [goto(seat.tile), run(() => this.sitLounge(c))];
  }

  /** Work or a prompt wakes a lounger: drop the seat and walk back to the (still reserved) desk. */
  private leaveLounge(c: Character): void {
    c.lounge = undefined;
    c.wanderAt = undefined;
    const home = c.home;
    if (!home || (c.phase !== "toLounge" && c.phase !== "lounging" && c.phase !== "trip")) return;
    c.phase = "trip";
    c.steps = [goto(home.tile), run(() => this.sit(c))];
  }

  /** Ambient trips: water cooler, plants, or a drink (coffee, vending, fridge) with the `drink` pose at the machine. */
  private wander(c: Character): void {
    if ((c.phase !== "seated" && c.phase !== "lounging") || c.activity !== "idle") {
      c.wanderAt = undefined;
      return;
    }
    if (c.wanderAt === undefined) {
      c.wanderAt = this.now + (WANDER_MIN_S + c.rng() * WANDER_SPAN_S) * 1000;
      return;
    }
    if (this.now < c.wanderAt) return;
    c.wanderAt = undefined;
    const spots: { tile: Tile; dir: Dir; pose: CharPose }[] = [];
    for (const p of this.layout.pois) {
      if (p.kind === "cooler") spots.push({ tile: p.tile, dir: "NE", pose: "stand" });
      else if (p.kind === "coffee" || p.kind === "vending" || p.kind === "fridge") spots.push({ tile: p.tile, dir: p.dir, pose: "drink" });
    }
    for (const t of this.layout.plantSpots) spots.push({ tile: t, dir: "NE", pose: "stand" });
    const spot = spots[Math.floor(c.rng() * spots.length)];
    if (spot) this.startTrip(c, spot.tile, spot.dir, spot.pose, spot.pose === "drink" ? DRINK_S : TRIP_PAUSE_S);
  }

  // --- ping-pong ---

  private matchOf(c: Character): Match | undefined {
    return this.matches.find((m) => m.players[0] === c || m.players[1] === c);
  }

  private matchEligible(c: Character): boolean {
    if (this.matchOf(c)) return false;
    if (c.ambient) return c.phase === "ambient";
    return (
      c.role === "worker" && !c.visitor && c.key === c.id && !!c.home && c.activity === "idle" &&
      (c.phase === "seated" || c.phase === "lounging")
    );
  }

  private tileOf(c: Character): Tile {
    return { x: Math.floor(c.pos.x), y: Math.floor(c.pos.y) };
  }

  private reaches(from: Tile, to: Tile): boolean {
    return !!findPath(from, to, (t) => !this.layout.blocked(t.x, t.y));
  }

  /** Picks the table and players and sends them off. `visitors`: fall back to two walk-in visitors. */
  private begin(table: number | undefined, visitors: boolean): boolean {
    const tables = this.layout.pingPong;
    const busy = new Set(this.matches.map((m) => m.table));
    let idx = table;
    if (idx === undefined) {
      const free = tables.map((_, i) => i).filter((i) => !busy.has(i));
      if (!visitors) {
        const ok = free.filter((i) => {
          const tile = tables[i]?.players[0].tile;
          return tile !== undefined && [...this.chars.values()].some((c) => this.matchEligible(c) && this.reaches(this.tileOf(c), tile));
        });
        free.splice(0, free.length, ...ok);
      }
      idx = free[Math.floor(this.rng() * free.length)];
    }
    const spot = idx === undefined ? undefined : tables[idx];
    if (idx === undefined || !spot || busy.has(idx)) return false;
    const near = (c: Character): number => Math.abs(c.pos.x - spot.players[0].tile.x) + Math.abs(c.pos.y - spot.players[0].tile.y);
    const idle = [...this.chars.values()]
      .filter((c) => this.matchEligible(c) && this.reaches(this.tileOf(c), spot.players[0].tile))
      .sort((a, b) => near(a) - near(b));
    let pair: [Character, Character];
    if (idle[0] && idle[1]) {
      pair = [idle[0], idle[1]];
    } else if (visitors) {
      pair = [this.newVisitor(), this.newVisitor()];
    } else {
      return false;
    }
    const durMs = (MATCH_MIN_S + this.rng() * MATCH_SPAN_S) * 1000;
    this.matches.push({ table: idx, players: pair, durMs });
    pair.forEach((c, k) => this.joinMatch(c, spot.players[k] as { tile: Tile; dir: Dir }));
    return true;
  }

  private newVisitor(): Character {
    this.visitors += 1;
    const id = `visitor:${this.visitors}`;
    const c = this.create(id, "worker", "Visitor", VISITOR_SHIRT);
    c.visitor = true;
    c.activity = "idle";
    this.chars.set(c.key, c);
    return c;
  }

  private joinMatch(c: Character, spot: { tile: Tile; dir: Dir }): void {
    c.lounge = undefined;
    c.spot = undefined;
    c.doing = undefined;
    c.wanderAt = undefined;
    c.loungeAt = undefined;
    c.phase = "toMatch";
    c.steps = [
      goto(spot.tile),
      run(() => {
        c.phase = "playing";
        c.dir = spot.dir;
        c.pose = "stand";
      }),
    ];
  }

  /** Both players go back: workers to their (still reserved) desk, visitors out the door. */
  private endMatch(m: Match): void {
    this.matches = this.matches.filter((x) => x !== m);
    for (const c of m.players) {
      if (c.phase !== "toMatch" && c.phase !== "playing") continue;
      if (c.ambient) {
        c.phase = "ambient";
        this.ambientNext(c);
      } else if (c.visitor) {
        c.phase = "leaving";
        c.steps = [goto(this.layout.spawn), this.removeStep(c)];
      } else if (c.home) {
        const home = c.home;
        c.phase = "trip";
        c.steps = [goto(home.tile), run(() => this.sit(c))];
      }
    }
  }

  private runMatches(): void {
    for (const m of [...this.matches]) {
      const [a, b] = m.players;
      const alive = (c: Character): boolean => c.phase === "toMatch" || c.phase === "playing";
      if (!alive(a) || !alive(b)) {
        this.endMatch(m);
        continue;
      }
      if (m.startedAt === undefined) {
        if (a.phase === "playing" && b.phase === "playing") {
          m.startedAt = this.now;
          m.endsAt = this.now + m.durMs;
        }
      } else if (m.endsAt !== undefined && this.now >= m.endsAt) {
        this.endMatch(m);
        continue;
      }
      for (const c of m.players) if (c.phase === "playing") c.pose = m.startedAt === undefined ? "stand" : "play";
    }
    if (this.nextMatchAt === undefined) this.nextMatchAt = this.now + this.matchInterval();
    if (this.now >= this.nextMatchAt) {
      this.nextMatchAt = this.now + (this.begin(undefined, false) ? this.matchInterval() : MATCH_RETRY_S * 1000);
    }
  }

  private matchInterval(): number {
    if (this.ambientCount > 0) return (AMBIENT_MATCH_MIN_S + this.rng() * AMBIENT_MATCH_SPAN_S) * 1000;
    return (MATCH_EVERY_MIN_S + this.rng() * MATCH_EVERY_SPAN_S) * 1000;
  }

  // --- ambient crowd ---

  /** Places the ambient crowd straight at their first activities (so the lounge and games are busy from the start). */
  private spawnAmbient(): void {
    this.ambientSpawned = true;
    for (let i = 0; i < this.ambientCount; i++) {
      const id = `ambient:${i}`;
      const c = this.create(id, "worker", "Visitor", AMBIENT_SHIRTS[i % AMBIENT_SHIRTS.length]);
      c.visitor = true;
      c.ambient = true;
      c.activity = "idle";
      this.chars.set(c.key, c);
      this.ambientNext(c, true);
    }
    if (this.ambientCount > 0) this.nextMatchAt = this.now + AMBIENT_FIRST_MATCH_S * 1000;
  }

  /** Free spots for each ambient activity (a spot held by another visitor, or a taken lounge seat, is skipped). */
  private ambientOptions(c: Character): Map<AmbientKind, { key: string; tile: Tile; dir: Dir; pose: CharPose; seat?: LoungeSeat }[]> {
    const held = new Set<string>();
    for (const o of this.chars.values()) if (o !== c && o.spot) held.add(o.spot);
    const out = new Map<AmbientKind, { key: string; tile: Tile; dir: Dir; pose: CharPose; seat?: LoungeSeat }[]>();
    const push = (kind: AmbientKind, tile: Tile, dir: Dir, pose: CharPose, seat?: LoungeSeat): void => {
      const key = `${tile.x},${tile.y}`;
      if (held.has(key)) return;
      const list = out.get(kind) ?? [];
      list.push({ key, tile, dir, pose, ...(seat ? { seat } : {}) });
      out.set(kind, list);
    };
    for (const s of this.layout.loungeSeats) {
      if (this.layout.zoneAt(s.tile.x, s.tile.y)?.kind === "boss" || !this.loungeFree(s)) continue;
      push("lounge", s.tile, s.dir, "sit-idle", s);
    }
    for (const p of this.layout.playSpots) push(p.kind, p.tile, p.dir, "stand");
    for (const p of this.layout.pois) {
      if (p.kind === "coffee" || p.kind === "vending" || p.kind === "fridge") push("drink", p.tile, p.dir, "drink");
      else if (p.kind === "cooler") push("cooler", p.tile, "NE", "stand");
    }
    for (const t of this.layout.plantSpots) push("plant", t, "NE", "stand");
    return out;
  }

  /** Sends an ambient visitor to its next activity; `place` puts it there at once, part way through its stay. */
  private ambientNext(c: Character, place = false): void {
    c.spot = undefined;
    c.lounge = undefined;
    c.doing = undefined;
    c.phase = "ambient";
    const opts = this.ambientOptions(c);
    const from = this.tileOf(c);
    for (let tries = 0; tries < 6; tries++) {
      const kinds = [...opts.keys()].filter((k) => (opts.get(k)?.length ?? 0) > 0);
      if (kinds.length === 0) break;
      const weight = (k: AmbientKind): number => AMBIENT[k].weight * (k === c.lastDoing ? 0.3 : 1);
      let r = c.rng() * kinds.reduce((n, k) => n + weight(k), 0);
      let kind = kinds[0] as AmbientKind;
      for (const k of kinds) {
        r -= weight(k);
        if (r <= 0) {
          kind = k;
          break;
        }
      }
      const list = opts.get(kind) ?? [];
      const [o] = list.splice(Math.floor(c.rng() * list.length), 1);
      if (!o) continue;
      if (!place && !this.reaches(from, o.tile)) continue;
      const cfg = AMBIENT[kind];
      const secs = (cfg.min + c.rng() * cfg.span) * (place ? 0.2 + c.rng() * 0.8 : 1);
      c.spot = o.key;
      c.lastDoing = kind;
      if (o.seat) c.lounge = o.seat;
      if (place) {
        c.pos = centre(o.tile);
        c.dir = o.dir;
      }
      c.steps = [
        goto(o.tile),
        run(() => {
          c.dir = o.dir;
          c.pose = o.pose;
          c.doing = kind;
        }),
        { k: "sleep", left: secs },
        run(() => this.ambientNext(c)),
      ];
      return;
    }
    // nothing free or reachable: stand where it is and try again shortly
    c.pose = "stand";
    c.steps = [{ k: "sleep", left: 5 }, run(() => this.ambientNext(c))];
  }

  // --- movement ---

  private route(c: Character, to: Tile): Vec[] {
    const from = { x: Math.round(c.pos.x - 0.5), y: Math.round(c.pos.y - 0.5) };
    const path = findPath(from, to, (t) => !this.layout.blocked(t.x, t.y));
    return (path ?? [to]).map(centre);
  }

  private advance(c: Character, dt: number): void {
    let t = dt;
    while (c.steps.length > 0) {
      const st = c.steps[0];
      if (!st) return;
      if (st.k === "do") {
        c.steps.shift();
        st.run();
        continue;
      }
      if (st.k === "sleep") {
        if (st.left > t) {
          st.left -= t;
          return;
        }
        t -= st.left;
        c.steps.shift();
        continue;
      }
      if (!st.path) {
        st.path = this.route(c, st.to);
        c.pose = "walk";
      }
      const next = st.path[0];
      if (!next) {
        c.steps.shift();
        continue;
      }
      const dx = next.x - c.pos.x;
      const dy = next.y - c.pos.y;
      const d = Math.hypot(dx, dy);
      if (d > 0) c.dir = dirOf(dx, dy);
      const move = c.speed * t;
      if (move < d) {
        c.pos = { x: c.pos.x + (dx / d) * move, y: c.pos.y + (dy / d) * move };
        c.dist += move;
        return;
      }
      c.pos = { x: next.x, y: next.y };
      c.dist += d;
      t -= d / c.speed;
      st.path.shift();
    }
  }

  private frameOf(c: Character): number {
    if (c.pose === "walk") return Math.floor(c.dist / 0.25) % 4;
    if (c.pose === "sit-type" || c.pose === "play") return Math.floor(this.now / 250) % 2;
    return 0;
  }

  private rollDay(nowMs: number): void {
    const key = this.dayKey(nowMs);
    if (key !== this.day) {
      this.day = key;
      this.papersToday = 0;
    }
  }

  private countRole(role: Role): number {
    let n = 0;
    for (const c of this.chars.values()) if (c.role === role && !c.visitor) n += 1;
    return n;
  }
}
