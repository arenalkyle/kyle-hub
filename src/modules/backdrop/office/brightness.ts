/** Default office evening light level, on the settings scale 0..100. */
export const DEFAULT_BRIGHTNESS = 60;

/** Stored brightness (0..100) as 0..1; anything malformed falls back to the default. */
export function officeBrightness(raw: unknown): number {
  const n = typeof raw === "number" && Number.isFinite(raw) ? raw : DEFAULT_BRIGHTNESS;
  return Math.min(100, Math.max(0, n)) / 100;
}
