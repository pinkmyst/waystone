// Bundles the walking client into one self-contained HTML file: dist/Waystone.html
import { build } from "esbuild";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const r = await build({
  entryPoints: ["packages/client/src/main.ts"],
  bundle: true, minify: true, write: false, format: "iife", target: "es2022",
  loader: { ".json": "json" },
});
const js = r.outputFiles[0].text.replace(/<\/script/g, "<\\/script");
const page = (artScript) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Waystone</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#1d3557}#game{width:100vw;height:100vh}#hud{position:fixed;inset:0;pointer-events:none}</style>
</head><body><div id="game"></div><canvas id="hud"></canvas>${artScript}<script>${js}</script></body></html>`;
// Public build (committed, CI): no bought art, placeholder drawings.
const html = page("");
mkdirSync("dist", { recursive: true });
writeFileSync("dist/Waystone.html", html);
console.log("dist/Waystone.html", (html.length / 1024).toFixed(0), "KB");

// Private build with the Szadi atlas embedded (licence: never commit or share it). Made only when the atlas exists:
// python tools/art/build-atlas.py <unpacked packs> art-packs/atlas
const ATLAS = "art-packs/atlas";
if (existsSync(`${ATLAS}/atlas.json`)) {
  const meta = JSON.parse(readFileSync(`${ATLAS}/atlas.json`, "utf8"));
  const pngs = meta.pages.map((p) => "data:image/png;base64," + readFileSync(`${ATLAS}/${p}`).toString("base64"));
  const art = { pngs, frames: meta.frames, groups: meta.groups, feet: meta.feet };
  const priv = page(`<script>window.WAYSTONE_ART=${JSON.stringify(art)}</script>`);
  mkdirSync("out", { recursive: true });
  writeFileSync("out/Waystone-art.html", priv);
  console.log("out/Waystone-art.html (private, with art)", (priv.length / 1024).toFixed(0), "KB");
}
