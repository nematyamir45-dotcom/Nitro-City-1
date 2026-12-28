// Terrain, mountain road and world layout constants
export const PITCH = 140;
export const N_BLK = 16;
export const HALF = (N_BLK * PITCH) / 2; // 1120
export const ROAD_HALF = 10;
export const LANE = 5;
export const MZ0 = -1130; // start of the mountain road (north of the city)
export const MOUNT_LEN = 2480;
export const RIVER_J = 9; // river occupies the block row between z-lines 9 and 10
export const RIVER_Z0 = -HALF + RIVER_J * PITCH + ROAD_HALF; // 150
export const RIVER_Z1 = -HALF + (RIVER_J + 1) * PITCH - ROAD_HALF; // 270
export const TUN_T0 = 1050;
export const TUN_T1 = 1250;

export const lineC = (i: number) => -HALF + i * PITCH;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash2(ix: number, iz: number) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbm(x: number, z: number, oct: number) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += vnoise(x * f, z * f) * amp; n += amp; amp *= 0.5; f *= 2.02; }
  return s / n;
}

let seed = 12345;
export const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return ((seed >>> 0) / 4294967296); };
export const setSeed = (s: number) => { seed = s | 0; };

export function roadX(z: number) {
  const t = -z - 1130;
  if (t <= 0) return 0;
  const a = smoothstep(120, 420, t) * (1 - (smoothstep(900, 1050, t) - smoothstep(1250, 1400, t)));
  return a * (105 * Math.sin(t / 115) + 30 * Math.sin(t / 41 + 1.3));
}
export function roadSlope(z: number) { return (roadX(z + 1) - roadX(z - 1)) / 2; }
export function roadH(t: number) { return 170 * smoothstep(100, 2450, t); }

function mountainRaw(x: number, z: number) {
  const foot = smoothstep(-1140, -1500, z) * 9 * fbm(x * 0.004 + 7, z * 0.004, 3);
  const m = smoothstep(-1250, -2100, z);
  const lat = 1 - smoothstep(1000, 1750, Math.abs(x));
  const fz = 1 - smoothstep(-3700, -3990, z);
  const n = fbm(x * 0.0016 + 3.1, z * 0.0016 - 1.7, 5);
  const rg = 1 - Math.abs(fbm(x * 0.0011 + 9, z * 0.0011 + 4, 4) * 2 - 1);
  const h = n * 190 + rg * rg * 270;
  return foot * lat + m * lat * fz * h;
}

export interface RoadProj { zs: number; d: number; sd: number; t: number }
export function projectRoad(x: number, z: number): RoadProj {
  let zs = z;
  for (let k = 0; k < 3; k++) {
    const s = roadSlope(zs);
    zs = z + ((x - roadX(zs)) * s) / (1 + s * s);
  }
  const rx = roadX(zs);
  const dx = x - rx, dz = z - zs;
  const d = Math.hypot(dx, dz);
  // signed: positive on +x side
  return { zs, d, sd: dx >= 0 ? d : -d, t: -zs - 1130 };
}

export function terrainHeight(x: number, z: number) {
  if (z > MZ0) return 0;
  const raw = mountainRaw(x, z);
  const p = projectRoad(x, z);
  const rh = roadH(Math.max(0, p.t));
  const b = smoothstep(12, 100, p.d);
  return rh * (1 - b) + raw * b;
}

// Height used by physics (flat in the city, terrain in the mountains)
export function groundHeight(x: number, z: number) {
  return z > MZ0 ? 0 : terrainHeight(x, z);
}
