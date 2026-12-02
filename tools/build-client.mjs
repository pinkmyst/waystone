// Bundles the walking client into one self-contained HTML file: dist/Waystone.html
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";

const r = await build({
  entryPoints: ["packages/client/src/main.ts"],
  bundle: true, minify: true, write: false, format: "iife", target: "es2022",
  loader: { ".json": "json" },
});
const js = r.outputFiles[0].text.replace(/<\/script/g, "<\\/script");
const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Waystone</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#1d3557}#game{width:100vw;height:100vh}#hud{position:fixed;inset:0;pointer-events:none}</style>
</head><body><div id="game"></div><canvas id="hud"></canvas><script>${js}</script></body></html>`;
mkdirSync("dist", { recursive: true });
writeFileSync("dist/Waystone.html", html);
console.log("dist/Waystone.html", (html.length / 1024).toFixed(0), "KB");
