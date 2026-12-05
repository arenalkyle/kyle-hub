// Executive boss desk: an L-shaped dark-wood desk (main run along y plus a return toward the boss), with a monitor
// seen from behind, lamp, phone, nameplate and keyboard. The main run is the 1x3 `bossDesk` footprint; the return
// is a separate 2x1 sprite in the sealed area behind it.
import { Kit, type Style } from "./kit";
import type { SpriteArt } from "./furniture";

export const BOSS_DESK_Z = 18;
const WOODS: Style = { top: "#6b4428", front: "#4a2e1b", side: "#3a2315" };
const EDGE: Style = { top: "#8a5b36", front: "#6b4428", side: "#573719" };

function mainDesk(state: "a" | "b"): Kit {
  const k = new Kit(96, 112, 48, 84);
  // body with drawer fronts on the visitor side (+u), then the overhanging top
  k.box(-0.5, 0.46, -1.46, 1.46, 0, 15, WOODS);
  for (const v of [-1.1, -0.3, 0.5]) {
    k.faceSide(v, v + 0.7, 0.46, 2, 13, "#53331f");
    k.faceSide(v + 0.28, v + 0.42, 0.46, 8, 9, "k");
  }
  k.box(-0.56, 0.56, -1.56, 1.56, 15, BOSS_DESK_Z, EDGE);
  // leather inlay
  k.top(-0.42, 0.42, -1.42, 1.42, BOSS_DESK_Z, "#3d2a1e");
  const z = BOSS_DESK_Z;
  // banker's lamp at the far end
  k.box(0.0, 0.2, -1.38, -1.18, z, z + 2, "#2a2d33");
  k.box(0.08, 0.12, -1.3, -1.26, z + 2, z + 11, "#c9a23c");
  k.box(-0.04, 0.24, -1.42, -1.14, z + 10, z + 15, { top: "#4fae6a", front: "#3b8a52", side: "#2e6e40" }, true);
  // monitor facing the boss (we see its back and the stand)
  k.box(-0.2, -0.1, -0.98, -0.5, z, z + 1, "#2a2d33");
  k.box(-0.18, -0.12, -0.78, -0.7, z + 1, z + 8, "#2a2d33");
  k.box(-0.14, -0.04, -1.1, -0.38, z + 6, z + 24, { top: "T", front: "U", side: "T" }, true);
  k.box(-0.04, 0.04, -0.9, -0.6, z + 9, z + 20, { top: "T", front: "T", side: "U" }, true);
  k.faceSide(-0.86, -0.64, 0.04, z + 11, z + 12, "V");
  k.faceSide(-0.86, -0.64, 0.04, z + 14, z + 15, "V");
  k.dot(0.0, -0.4, z + 8, state === "a" ? "g" : "y");
  // keyboard in front of the chair
  k.box(-0.4, -0.18, -0.1, 0.5, z, z + 1, { top: "i", front: "j", side: "h" });
  // nameplate facing the visitor
  k.box(0.2, 0.3, 0.55, 1.05, z, z + 4, { top: "#e8c05a", front: "#c9a23c", side: "#e8c05a" }, true);
  k.faceSide(0.62, 0.98, 0.3, z + 1, z + 2, "#6b4a12");
  // desk phone
  k.box(0.0, 0.3, 1.1, 1.4, z, z + 3, "#2a2d33");
  k.box(0.04, 0.26, 1.14, 1.2, z + 3, z + 4, "#3c404b");
  k.box(0.04, 0.26, 1.3, 1.36, z + 3, z + 4, "#3c404b");
  k.outlineInside();
  return k;
}

function returnDesk(): Kit {
  const k = new Kit(96, 64, 48, 44);
  k.box(-1, 1, -0.46, 0.46, 0, 15, WOODS);
  for (const u of [-0.8, 0.0]) {
    k.face(u, u + 0.7, 0.46, 2, 13, "#53331f");
    k.face(u + 0.28, u + 0.42, 0.46, 8, 9, "k");
  }
  k.box(-1.0, 1.0, -0.52, 0.56, 15, BOSS_DESK_Z, EDGE);
  k.top(-0.94, 0.94, -0.46, 0.5, BOSS_DESK_Z, "#3d2a1e");
  // small tray with a pen holder
  k.box(-0.7, -0.4, -0.2, 0.1, BOSS_DESK_Z, BOSS_DESK_Z + 5, { top: "#2a2d33", front: "#3c404b", side: "#2a2d33" });
  k.outlineInside();
  return k;
}

const [a, b] = Kit.crop([mainDesk("a"), mainDesk("b")]) as [SpriteArt, SpriteArt];
const ret = returnDesk().art();

/** `bossDesk_a|b` anchor at the footprint centre of the 1x3 run; `bossReturn` at the centre of its 2x1 footprint. */
export const BOSS_ART: Readonly<Record<string, SpriteArt>> = { bossDesk_a: a, bossDesk_b: b, bossReturn: ret };
