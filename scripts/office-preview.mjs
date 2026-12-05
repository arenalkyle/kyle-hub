// Bundles the office preview into one self-contained HTML file (dist-preview/office-preview.html).
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const out = resolve(root, "dist-preview/office-preview.html");

const result = await build({
  entryPoints: [resolve(root, "src/modules/backdrop/office/preview.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  write: false,
  logLevel: "warning",
});
const js = (result.outputFiles[0]?.text ?? "").replace(/<\/script/gi, "<\/script");
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Office preview</title>
<style>
html, body { margin: 0; height: 100%; background: #8f5e36; overflow: hidden; }
canvas { display: block; width: 100vw; height: 100vh; cursor: grab; touch-action: none; }
</style>
</head>
<body>
<canvas id="office"></canvas>
<script>${js}</script>
</body>
</html>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`office preview: ${out} (${(html.length / 1024).toFixed(1)} KB)`);
