// The continent. Every tile is a pure function of (seed, x, y): nothing is stored for untouched land.
// Positions are in tiles (world units). 5 tiles = 1 second of walking.
import { fbm, makeSimplex, ridged, seedToInt } from "./noise.js";

export interface WorldGenConfig {
  seaLevel: number;
  beachHeight: number;
  mountainHeight: number;
  peakHeight: number;
  continent: { radius: number; coastNoiseScale: number; coastNoiseAmount: number; warpScale: number; warpAmount: number };
  relief: { detailWavelength: number; mountainWavelength: number; mountainStrength: number };
  climate: { moistureWavelength: number; temperatureNoiseWavelength: number; temperatureNoiseAmount: number; heightCooling: number };
  volcanoIsle: { offsetX: number; offsetY: number; radius: number };
  lakes: { wavelength: number; threshold: number };
  borders: { wobble: number; wobbleWavelength: number };
  variety: { wavelength: number; threshold: number; rareWavelength: number; rareThreshold: number };
  rivers: { wavelength: number; width: number; maxHeight: number };
  ponds: { wavelength: number; threshold: number; minMoisture: number };
  cover: { wavelength: number; broadWavelength: number };
}

export type RegionId =
  | "deep_sea" | "sea" | "lake" | "stream" | "beach" | "meadow" | "flower_field" | "heath"
  | "forest" | "birch_wood" | "autumn_wood" | "deep_forest" | "fungal_wood" | "jungle" | "swamp"
  | "savanna" | "desert" | "badlands" | "dry_wash" | "tundra" | "taiga" | "snow" | "mountain" | "peak" | "ash" | "lava";

export interface TileSample {
  height: number;      // < seaLevel is water
  temperature: number; // -1 cold .. 1 hot
  moisture: number;    // 0 dry .. 1 wet
  region: RegionId;
}

export interface World {
  seed: string;
  size: number; // tiles across (square)
  volcano: { x: number; y: number; r: number };
  sample(x: number, y: number): TileSample;
  height(x: number, y: number): number;
  /** Plant cover 0..1: groves (high) and clearings (low). For decoration density. */
  cover(x: number, y: number): number;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function createWorld(seed: string, size: number, cfg: WorldGenConfig): World {
  const s = seedToInt(seed);
  // Independent noise fields, each from its own derived seed.
  const nWarpX = makeSimplex(s ^ 0x1001);
  const nWarpY = makeSimplex(s ^ 0x2002);
  const nCoast = makeSimplex(s ^ 0x3003);
  const nDetail = makeSimplex(s ^ 0x4004);
  const nMount = makeSimplex(s ^ 0x5005);
  const nMountMask = makeSimplex(s ^ 0x6006);
  const nMoist = makeSimplex(s ^ 0x7007);
  const nTemp = makeSimplex(s ^ 0x8008);
  const nLake = makeSimplex(s ^ 0x9009);
  const nWobX = makeSimplex(s ^ 0xa00a);
  const nWobY = makeSimplex(s ^ 0xb00b);
  const nVar = makeSimplex(s ^ 0xc00c);
  const nRare = makeSimplex(s ^ 0xd00d);
  const nRiver = makeSimplex(s ^ 0xe00e);
  const nRiverWarp = makeSimplex(s ^ 0xf00f);
  const nPond = makeSimplex(s ^ 0x1110);
  const nCover = makeSimplex(s ^ 0x1221);

  // Volcano isle: mirrored into a seed-chosen quadrant, always out at sea.
  const qx = (s & 1) ? 1 : -1;
  const qy = (s & 2) ? 1 : -1;
  const volcano = {
    x: size * (0.5 + qx * cfg.volcanoIsle.offsetX),
    y: size * (0.5 + qy * cfg.volcanoIsle.offsetY),
    r: size * cfg.volcanoIsle.radius,
  };

  const C = cfg.continent, R = cfg.relief, K = cfg.climate;
  const B = cfg.borders, V = cfg.variety, RV = cfg.rivers, P = cfg.ponds, CV = cfg.cover;

  function height(x: number, y: number): number {
    const nx = x / size - 0.5;
    const ny = y / size - 0.5;
    // Domain warp bends the coastline into bays and peninsulas.
    const wx = nx + C.warpAmount * fbm(nWarpX, nx * C.warpScale, ny * C.warpScale, 3);
    const wy = ny + C.warpAmount * fbm(nWarpY, nx * C.warpScale, ny * C.warpScale, 3);
    const d = Math.sqrt(wx * wx + wy * wy) / C.radius;
    const coast = fbm(nCoast, wx * C.coastNoiseScale + 11.3, wy * C.coastNoiseScale - 7.1, 5) * C.coastNoiseAmount;
    let base = (1 - d) + coast; // > 0 roughly means land
    // Guarantee open sea at the world's edge.
    const edge = Math.max(Math.abs(nx), Math.abs(ny));
    base -= smoothstep(0.40, 0.5, edge) * 1.5;

    const detail = fbm(nDetail, x / R.detailWavelength, y / R.detailWavelength, 5) * 0.08;
    let h = base * 0.45 + detail;

    // Mountain chains: ridged noise, only where a slow mask allows, only inland.
    const land = smoothstep(0.02, 0.25, base);
    const mask = smoothstep(-0.2, 0.35, fbm(nMountMask, x / (R.mountainWavelength * 2.2), y / (R.mountainWavelength * 2.2), 3));
    const ridge = ridged(nMount, x / R.mountainWavelength, y / R.mountainWavelength, 5);
    h += smoothstep(0.45, 0.95, ridge) * R.mountainStrength * mask * land;

    // Volcano isle cone.
    const vd = Math.hypot(x - volcano.x, y - volcano.y) / volcano.r * (1 + 0.25 * fbm(nCoast, x / 700, y / 700, 3));
    if (vd < 1.6) {
      const cone = Math.pow(clamp(1 - vd / 1.4, 0, 1), 1.3) * 0.95 - 0.04 + detail * 0.5;
      h = Math.max(h, cone);
    }
    return h;
  }

  function cover(x: number, y: number): number {
    const a = fbm(nCover, x / CV.wavelength, y / CV.wavelength, 3);
    const b = fbm(nCover, x / CV.broadWavelength + 50, y / CV.broadWavelength - 50, 2);
    return clamp(0.5 + a * 0.75 + b * 0.5, 0, 1);
  }

  function sample(x: number, y: number): TileSample {
    const h = height(x, y);
    // Read climate through a small wobble so region borders are ragged, not smooth curves.
    const cx = x + B.wobble * fbm(nWobX, x / B.wobbleWavelength, y / B.wobbleWavelength, 3);
    const cy = y + B.wobble * fbm(nWobY, x / B.wobbleWavelength, y / B.wobbleWavelength, 3);
    const lat = (cy / size) * 2 - 1; // -1 north .. 1 south
    let temperature = lat * 0.8 + 0.1 + fbm(nTemp, cx / K.temperatureNoiseWavelength, cy / K.temperatureNoiseWavelength, 3) * K.temperatureNoiseAmount;
    temperature -= Math.max(0, h - 0.1) * K.heightCooling;
    temperature = clamp(temperature, -1, 1);
    const moisture = clamp(0.5 - Math.max(0, lat) * 0.18 + 0.5 * 1.7 * fbm(nMoist, cx / K.moistureWavelength, cy / K.moistureWavelength, 4), 0, 1);
    const variety = fbm(nVar, cx / V.wavelength, cy / V.wavelength, 3) * 1.6;      // about -1..1
    const rare = fbm(nRare, cx / V.rareWavelength, cy / V.rareWavelength, 3) * 0.5 + 0.5; // 0..1

    let region: RegionId;
    const vd = Math.hypot(x - volcano.x, y - volcano.y) / volcano.r;
    if (h < cfg.seaLevel) {
      region = h < cfg.seaLevel - 0.035 ? "deep_sea" : "sea";
      return { height: h, temperature, moisture, region };
    }
    if (vd < 1.5) {
      region = vd < 0.14 ? "lava" : h < cfg.beachHeight ? "beach" : "ash";
      return { height: h, temperature, moisture, region };
    }
    // Streams: a thin band where warped noise crosses zero, in the lowlands. Width wobbles.
    if (h > cfg.beachHeight && h < RV.maxHeight && temperature > -0.55) {
      const rx = x + 400 * fbm(nRiverWarp, x / 1500, y / 1500, 2), ry = y + 400 * fbm(nRiverWarp, x / 1500 + 9, y / 1500 - 9, 2);
      const band = Math.abs(fbm(nRiver, rx / RV.wavelength, ry / RV.wavelength, 3));
      const width = RV.width * (0.55 + 0.9 * (fbm(nRiver, x / 900 + 30, y / 900, 2) * 0.5 + 0.5)) * smoothstep(RV.maxHeight, RV.maxHeight - 0.08, h);
      if (band < width) {
        region = moisture < 0.38 && temperature > 0.3 ? "dry_wash" : "stream";
        return { height: h, temperature, moisture, region };
      }
    }
    if (h < cfg.beachHeight) {
      region = temperature < -0.5 ? "snow" : "beach";
    } else if (h > cfg.peakHeight) {
      region = "peak";
    } else if (h > cfg.mountainHeight) {
      region = temperature < -0.35 ? "snow" : "mountain";
    } else if (h < 0.26 && fbm(nLake, x / cfg.lakes.wavelength, y / cfg.lakes.wavelength, 3) * 0.5 + 0.5 > cfg.lakes.threshold) {
      region = "lake";
    } else if (h < 0.3 && moisture > P.minMoisture && fbm(nPond, x / P.wavelength, y / P.wavelength, 2) * 0.5 + 0.5 > P.threshold) {
      region = "lake"; // small pond
    } else if (temperature < -0.5) {
      region = "snow";
    } else if (temperature < -0.22) {
      region = moisture > 0.5 ? "taiga" : variety > V.threshold ? "taiga" : variety < -V.threshold ? "heath" : "tundra";
    } else if (temperature > 0.42) {
      if (moisture < 0.42) region = variety > V.threshold ? "badlands" : "desert";
      else if (moisture < 0.58) region = "savanna";
      else if (moisture > 0.72 && h < 0.14) region = "swamp";
      else region = "jungle";
    } else {
      if (moisture > 0.74 && h < 0.14) region = "swamp";
      else if (moisture > 0.64) region = rare > V.rareThreshold ? "fungal_wood" : "deep_forest";
      else if (moisture > 0.47) {
        region = variety > V.threshold ? "birch_wood" : variety < -V.threshold && temperature < 0.2 ? "autumn_wood" : "forest";
      } else if (temperature > 0.25 && moisture < 0.3) region = "savanna";
      else region = variety > V.threshold ? "flower_field" : variety < -V.threshold && moisture > 0.36 ? "heath" : "meadow";
    }
    return { height: h, temperature, moisture, region };
  }

  return { seed, size, volcano, sample, height, cover };
}
