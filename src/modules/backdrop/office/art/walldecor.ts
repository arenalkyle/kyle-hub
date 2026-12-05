// Wall decoration helpers: window blinds (ASCII transform of the glass area) and poster designs.

/** Replaces the top `fraction` of the glass rows (`g`/`G`) with blind slats (`K`/`U`) and a pull bar (`k`). */
export function withBlinds(rows: readonly string[], fraction: number): string[] {
  const glass = rows.map((r, i) => (/[gG]/.test(r) ? i : -1)).filter((i) => i >= 0);
  if (glass.length === 0 || fraction <= 0) return [...rows];
  const r0 = glass[0] as number;
  const r1 = glass[glass.length - 1] as number;
  const limit = r0 + Math.max(2, Math.round((r1 - r0 + 1) * fraction));
  return rows.map((row, i) => {
    if (i < r0 || i > limit) return row;
    const slat = i === limit ? "k" : (i - r0) % 2 === 0 ? "K" : "U";
    return row.replace(/[gG]/g, slat);
  });
}

export interface PosterDesign {
  frame: string;
  paper: string;
  /** Horizontal bands (colour, from the top as fractions of the height). */
  bands: ReadonlyArray<{ colour: string; from: number; to: number }>;
}

export const POSTERS: readonly PosterDesign[] = [
  { frame: "#3a2a1c", paper: "#f3ead2", bands: [{ colour: "#d9534f", from: 0.2, to: 0.5 }, { colour: "#3f7f8f", from: 0.6, to: 0.8 }] },
  { frame: "#2a211b", paper: "#7fb4d9", bands: [{ colour: "#fbfaf4", from: 0.55, to: 0.75 }, { colour: "#e8c05a", from: 0.15, to: 0.35 }] },
  { frame: "#6b4428", paper: "#f6e3b4", bands: [{ colour: "#6d8b4a", from: 0.25, to: 0.45 }, { colour: "#8a6fb5", from: 0.55, to: 0.8 }] },
  { frame: "#2a211b", paper: "#2f3a52", bands: [{ colour: "#e4a45c", from: 0.2, to: 0.4 }, { colour: "#f2f0ea", from: 0.5, to: 0.65 }] },
];
