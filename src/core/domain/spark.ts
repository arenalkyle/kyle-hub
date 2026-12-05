// Pure sparkline helpers shared by the Command Center cards and the office popovers (ADR-0015, 2026-12-05 amendment 2).

const fmtNum = (n: number): string => String(Math.round(n * 100) / 100);

/** SVG path data (`M`/`L` commands) for a sparkline in a `0 0 width height` viewBox. Empty input gives "". */
export function sparklinePath(values: readonly number[], width: number, height: number): string {
  if (values.length === 0) return "";
  const max = Math.max(...values, 0);
  const scale = max > 0 ? max : 1;
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return values
    .map((v, i) => `${i === 0 ? "M" : "L"}${fmtNum(i * step)} ${fmtNum(height - (Math.max(v, 0) / scale) * height)}`)
    .join(" ");
}

/** Resamples `values` to `n` columns (nearest, oldest first) and returns each column's height in 0..h (integer px). Empty input gives []. */
export function sparkColumns(values: readonly number[], n: number, h: number, max?: number): number[] {
  if (values.length === 0 || n <= 0) return [];
  const top = max ?? Math.max(...values, 0);
  const scale = top > 0 ? top : 1;
  return Array.from({ length: n }, (_, i) => {
    const v = values[Math.min(values.length - 1, Math.round((i * (values.length - 1)) / Math.max(1, n - 1)))] ?? 0;
    return Math.round((Math.min(Math.max(v, 0), scale) / scale) * h);
  });
}
