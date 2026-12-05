/** FNV-1a 32-bit hash of a string (unsigned). */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface Look {
  outfit: number; // 0..7
  skin: number; // 0..4
  hairStyle: number; // 0..3
  hairColor: number; // 0..5
  shirt?: string;
}

/** Stable look for a context id. `paneColor` (when given) becomes the shirt. */
export function appearanceOf(id: string, paneColor?: string): Look {
  const pick = (field: string, n: number): number => fnv1a(`${id}:${field}`) % n;
  const look: Look = {
    outfit: pick("outfit", 8),
    skin: pick("skin", 5),
    hairStyle: pick("hairStyle", 4),
    hairColor: pick("hairColor", 6),
  };
  if (paneColor) look.shirt = paneColor;
  return look;
}
