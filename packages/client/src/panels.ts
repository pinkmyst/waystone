// Backpack and skills windows (plain HTML over the game), plus tier-tinted item icons.
import type { Content, Material } from "../../shared/src/rules/content";
import { itemWeight } from "../../shared/src/rules/gather";
import { packWeight, removeItems } from "../../shared/src/rules/inventory";
import type { Gathering } from "./gathering";

const css = `
.wpanel{position:fixed;z-index:20;background:rgba(22,18,14,.94);border:2px solid #cfb77a;border-radius:6px;color:#efe6d2;
  font:14px/1.35 "Segoe UI",sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);min-width:280px;max-width:min(380px,92vw)}
.wpanel h3{margin:0;padding:8px 12px;font:600 17px Georgia,serif;color:#fff6d5;border-bottom:1px solid #5a4a30;display:flex;justify-content:space-between;align-items:center}
.wpanel .x{cursor:pointer;color:#cfb77a;font-size:18px;padding:0 4px;background:none;border:0}
.wpanel .body{padding:8px 12px 12px;max-height:60vh;overflow:auto}
.wrow{display:grid;grid-template-columns:30px 1fr auto auto;gap:8px;align-items:center;padding:4px 0;border-bottom:1px solid rgba(207,183,122,.15)}
.wrow img{width:28px;height:28px;image-rendering:pixelated}
.wrow button,.wpanel .tools span{background:#3a2f22;color:#efe6d2;border:1px solid #7a6440;border-radius:3px;font-size:12px;padding:3px 6px;cursor:pointer}
.wrow button:hover{background:#56452f}
.wmeta{color:#b9ab8c;font-size:12px}
.wbar{height:6px;background:#3a2f22;border-radius:3px;overflow:hidden;margin-top:3px}.wbar i{display:block;height:100%;background:#cfb77a}
.wskill{padding:6px 0;border-bottom:1px solid rgba(207,183,122,.15)}
.wskill b{font-weight:600}.wskill span{float:right;font-variant-numeric:tabular-nums}
`;

const iconCache = new Map<string, string>();
/** One grey log or ore drawing, recoloured with the material's three tint colours. */
export function itemIcon(m: Material): string {
  const key = m.id; const hit = iconCache.get(key); if (hit) return hit;
  const c = document.createElement("canvas"); c.width = c.height = 16; const g = c.getContext("2d")!;
  const [dark, mid, light] = m.tint;
  if (m.class === "wood") {
    g.fillStyle = dark; g.fillRect(2, 6, 12, 6); g.fillStyle = mid; g.fillRect(2, 6, 12, 4); g.fillStyle = light; g.fillRect(3, 7, 10, 1);
    g.fillStyle = light; g.fillRect(12, 6, 3, 6); g.fillStyle = mid; g.fillRect(13, 8, 1, 2); g.fillStyle = dark; g.fillRect(1, 7, 1, 4);
  } else {
    g.fillStyle = dark; g.fillRect(3, 6, 10, 7); g.fillRect(5, 4, 6, 2);
    g.fillStyle = mid; g.fillRect(4, 6, 7, 5); g.fillRect(6, 5, 4, 1);
    g.fillStyle = light; g.fillRect(5, 6, 2, 2); g.fillRect(9, 8, 1, 1);
    if (m.tier >= 5) { g.fillStyle = "rgba(255,255,255,0.8)"; g.fillRect(10, 5, 1, 1); g.fillRect(6, 10, 1, 1); }
  }
  const url = c.toDataURL(); iconCache.set(key, url); return url;
}

function panel(id: string, title: string, right: string): HTMLDivElement {
  const p = document.createElement("div"); p.className = "wpanel"; p.id = id; p.style.display = "none";
  p.style.cssText += right;
  p.innerHTML = `<h3><span>${title}</span><button class="x" aria-label="Close">×</button></h3><div class="body"></div>`;
  p.querySelector(".x")!.addEventListener("click", () => { p.style.display = "none"; });
  p.addEventListener("pointerdown", (e) => e.stopPropagation());
  document.body.appendChild(p); return p;
}

export class Panels {
  pack: HTMLDivElement; skills: HTMLDivElement;
  constructor(private c: Content, private gs: Gathering) {
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    this.pack = panel("wpack", "Backpack", "right:20px;top:160px;");
    this.skills = panel("wskills", "Skills", "left:20px;top:20px;");
  }
  toggle(which: "pack" | "skills") {
    const p = which === "pack" ? this.pack : this.skills;
    p.style.display = p.style.display === "none" ? "block" : "none";
    this.render();
  }
  isOpen(which: "pack" | "skills") { return (which === "pack" ? this.pack : this.skills).style.display !== "none"; }

  render() {
    const c = this.c, g = this.gs.g;
    if (this.isOpen("pack")) {
      const w = itemWeight(c), weight = packWeight(g.pack, w), cap = c.ruleset.carryWeight;
      const rows = [...g.pack.stacks].sort((a, b) => a.item.localeCompare(b.item)).map((s) => {
        const m = c.materials.get(s.item.slice(s.item.indexOf("_") + 1))!;
        const name = m.class === "wood" ? `${m.name} log` : `${m.name} ore`;
        return `<div class="wrow"><img alt="" src="${itemIcon(m)}"><div>${name}<div class="wmeta">tier ${m.tier} · ${(w(s.item) * s.count).toFixed(1)} st</div></div>
          <b>${s.count}</b><span><button data-drop="${s.item}" data-n="1">Drop 1</button> <button data-drop="${s.item}" data-n="all">All</button></span></div>`;
      }).join("");
      const body = this.pack.querySelector(".body")!;
      body.innerHTML = `<div class="wmeta">Weight ${weight.toFixed(1)} / ${cap} stones</div><div class="wbar"><i style="width:${Math.min(100, weight / cap * 100)}%"></i></div>
        <div class="tools wmeta" style="margin:8px 0">Tools: <span>Hatchet</span> <span>Pickaxe</span></div>
        ${rows || `<div class="wmeta" style="padding:10px 0">Empty. Double-click a tree or rock to gather.</div>`}`;
      body.querySelectorAll<HTMLButtonElement>("button[data-drop]").forEach((b) => b.addEventListener("click", () => {
        const item = b.dataset.drop!, n = b.dataset.n === "all" ? Infinity : 1;
        removeItems(g.pack, item, n); this.render();
      }));
    }
    if (this.isOpen("skills")) {
      const sk = Object.entries(c.gathering.skills).map(([id, s]) => {
        const v = this.gs.skill(id);
        return `<div class="wskill"><b>${s.name}</b><span>${v.toFixed(1)}</span><div class="wbar"><i style="width:${v}%"></i></div></div>`;
      }).join("");
      this.skills.querySelector(".body")!.innerHTML = `${sk}
        <p class="wmeta">Skills rise by use, slower as they grow. Each area teaches only up to a point: to keep improving, work trees and rocks further from town.</p>`;
    }
  }
}
