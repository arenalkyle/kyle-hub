// Bundles the office preview into one self-contained HTML file (dist-preview/office-preview.html).
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
// the office's own rules (tooltip, popover) come straight from styles.css, with Obsidian-like fallbacks for its variables
const officeCss = readFileSync(resolve(root, "styles.css"), "utf8").split("\n").filter((l) => l.startsWith(".kh-backdrop-")).join("\n");
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Office preview</title>
<style>
html, body { margin: 0; height: 100%; background: #8f5e36; overflow: hidden; }
canvas { display: block; width: 100vw; height: 100vh; cursor: grab; touch-action: none; }
canvas.is-hover { cursor: pointer; }
:root { --background-secondary: #262626; --background-modifier-border: #3d3d3d; --text-normal: #dadada; --text-muted: #a0a0a0; --interactive-accent: #7c5cff; --font-smallest: 11px; --font-ui-smaller: 12px; --font-semibold: 600; --shadow-s: 0 1px 4px rgba(0,0,0,.4); --shadow-l: 0 4px 16px rgba(0,0,0,.5); }
#layer { position: fixed; inset: 0; pointer-events: none; overflow: hidden; font-family: system-ui, sans-serif; }
${officeCss.replace(/^\.kh-backdrop-office.*$/gm, "")}
</style>
</head>
<body>
<canvas id="office"></canvas>
<div id="layer"></div>
<script>${js}</script>
</body>
</html>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`office preview: ${out} (${(html.length / 1024).toFixed(1)} KB)`);
