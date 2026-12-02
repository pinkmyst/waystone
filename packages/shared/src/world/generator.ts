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
}

export type RegionId =
  | "deep_sea" | "sea" | "lake" | "beach" | "meadow" | "forest" | "deep_forest" | "swamp"
  | "savanna" | "desert" | "tundra" | "taiga" | "snow" | "mountain" | "peak" | "ash" | "lava";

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

  // Volcano isle: mirrored into a seed-chosen quadrant, always out at sea.
  const qx = (s & 1) ? 1 : -1;
  const qy = (s & 2) ? 1 : -1;
  const volcano = {
    x: size * (0.5 + qx * cfg.volcanoIsle.offsetX),
    y: size * (0.5 + qy * cfg.volcanoIsle.offsetY),
    r: size * cfg.volcanoIsle.radius,
  };

  const C = cfg.continent;
  const R = cfg.relief;
  const K = cfg.climate;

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

  function sample(x: number, y: number): TileSample {
    const h = height(x, y);
    const lat = (y / size) * 2 - 1; // -1 north .. 1 south
    let temperature = lat * 0.85 + 0.04 + fbm(nTemp, x / K.temperatureNoiseWavelength, y / K.temperatureNoiseWavelength, 3) * K.temperatureNoiseAmount;
    temperature -= Math.max(0, h - 0.1) * K.heightCooling;
    temperature = clamp(temperature, -1, 1);
    const moisture = clamp(0.5 - Math.max(0, lat) * 0.18 + 0.5 * 1.7 * fbm(nMoist, x / K.moistureWavelength, y / K.moistureWavelength, 4), 0, 1);

    let region: RegionId;
    const vd = Math.hypot(x - volcano.x, y - volcano.y) / volcano.r;
    if (h < cfg.seaLevel) {
      region = h < cfg.seaLevel - 0.035 ? "deep_sea" : "sea";
    } else if (vd < 1.5) {
      region = vd < 0.14 ? "lava" : h < cfg.beachHeight ? "beach" : "ash";
    } else if (h < cfg.beachHeight) {
      region = temperature < -0.5 ? "snow" : "beach";
    } else if (h > cfg.peakHeight) {
      region = "peak";
    } else if (h > cfg.mountainHeight) {
      region = temperature < -0.35 ? "snow" : "mountain";
    } else if (h < 0.26 && fbm(nLake, x / cfg.lakes.wavelength, y / cfg.lakes.wavelength, 3) * 0.5 + 0.5 > cfg.lakes.threshold) {
      region = "lake";
    } else if (temperature < -0.5) {
      region = "snow";
    } else if (temperature < -0.22) {
      region = moisture > 0.5 ? "taiga" : "tundra";
    } else if (temperature > 0.42) {
      region = moisture < 0.42 ? "desert" : moisture < 0.58 ? "savanna" : moisture > 0.72 && h < 0.14 ? "swamp" : "forest";
    } else {
      if (moisture > 0.74 && h < 0.14) region = "swamp";
      else if (moisture > 0.64) region = "deep_forest";
      else if (moisture > 0.47) region = "forest";
      else if (temperature > 0.25 && moisture < 0.3) region = "savanna";
      else region = "meadow";
    }
    return { height: h, temperature, moisture, region };
  }

  return { seed, size, volcano, sample, height };
}
