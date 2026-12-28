import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  HALF, MOUNT_LEN, MZ0, N_BLK, PITCH, RIVER_J, RIVER_Z0, RIVER_Z1, ROAD_HALF, TUN_T0, TUN_T1,
  clamp, fbm, lineC, rand, roadH, roadSlope, roadX, setSeed, smoothstep, terrainHeight, projectRoad,
} from './terrain';
import * as TX from './textures';

export interface AABB { minX: number; maxX: number; minZ: number; maxZ: number }
export const snowU = { value: 0 };

export function snowable(m: THREE.MeshStandardMaterial, k: number) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSnow = snowU; sh.uniforms.uSnowK = { value: k };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow;\nuniform float uSnowK;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9,0.93,0.98), uSnow*uSnowK);');
  };
}

type V3 = [number, number, number];
class GB {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  quad(a: V3, b: V3, c: V3, d: V3, n: V3, uvs: number[], color: V3) {
    const o = this.pos.length / 3;
    for (const p of [a, b, c, d]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.col.push(color[0], color[1], color[2]); }
    this.uv.push(...uvs);
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, color: V3, uvScale = 0.25) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [0, 0, w * uvScale, 0, w * uvScale, h * uvScale, 0, h * uvScale], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [0, 0, w * uvScale, 0, w * uvScale, h * uvScale, 0, h * uvScale], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [0, 0, d * uvScale, 0, d * uvScale, h * uvScale, 0, h * uvScale], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [0, 0, d * uvScale, 0, d * uvScale, h * uvScale, 0, h * uvScale], color);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [0, 0, w * uvScale, 0, w * uvScale, d * uvScale, 0, d * uvScale], color);
  }
  top(cx: number, y: number, cz: number, w: number, d: number, color: V3, uvScale = 0.1) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [0, 0, w * uvScale, 0, w * uvScale, d * uvScale, 0, d * uvScale], color);
  }
  // facade walls with window uv
  facade(cx: number, cz: number, w: number, d: number, y0: number, h: number, color: V3, ou: number, ov: number) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, y1 = y0 + h;
    const fl = Math.max(1, Math.round(h / 3.6)), v1 = fl / 16;
    const uw = Math.max(2, Math.round(w / 3.6)) / 8, ud = Math.max(2, Math.round(d / 3.6)) / 8;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [ou, ov, ou + uw, ov, ou + uw, ov + v1, ou, ov + v1], color);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [ou, ov, ou + uw, ov, ou + uw, ov + v1, ou, ov + v1], color);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [ou, ov, ou + ud, ov, ou + ud, ov + v1, ou, ov + v1], color);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [ou, ov, ou + ud, ov, ou + ud, ov + v1, ou, ov + v1], color);
  }
  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const CELL = 64;
const ckey = (cx: number, cz: number) => (cx + 200) * 1000 + (cz + 200);

export interface Quality { trees: number; shadows: boolean; shadowSize: number; traffic: number; peds: number; pixel: number; terrainStep: number }
export const QUALITY: Record<string, Quality> = {
  low: { trees: 0.3, shadows: false, shadowSize: 1024, traffic: 18, peds: 20, pixel: 1, terrainStep: 20 },
  medium: { trees: 0.6, shadows: true, shadowSize: 1024, traffic: 30, peds: 36, pixel: 1.25, terrainStep: 14 },
  high: { trees: 1, shadows: true, shadowSize: 2048, traffic: 44, peds: 60, pixel: 1.75, terrainStep: 12 },
};

export class World {
  group = new THREE.Group();
  hash = new Map<number, AABB[]>();
  facadeMats: THREE.MeshStandardMaterial[] = [];
  signMat!: THREE.MeshBasicMaterial;
  roadMats: THREE.MeshStandardMaterial[] = [];
  lampHead!: THREE.MeshBasicMaterial;
  poolMat!: THREE.MeshBasicMaterial;
  lens0!: THREE.MeshBasicMaterial;
  lens1!: THREE.MeshBasicMaterial;
  water!: THREE.MeshStandardMaterial;
  waterTex!: THREE.Texture;
  signalPhase = 0; // 0 axis0 green (moving along z); 1 axis1 green; -1 all red
  parkCenters: { x: number; z: number }[] = [];
  grassMats: THREE.MeshStandardMaterial[] = [];
  treeMat!: THREE.MeshStandardMaterial;

  constructor(public scene: THREE.Scene, private q: Quality) {
    scene.add(this.group);
    setSeed(777);
    this.buildGround();
    this.buildRoads();
    this.buildBlocks();
    this.buildRiver();
    this.buildMountain();
    this.buildLamps();
    this.buildTrafficLights();
    this.buildTrees();
  }

  // ---- collision ----
  addBox(b: AABB) {
    for (let cx = Math.floor(b.minX / CELL); cx <= Math.floor(b.maxX / CELL); cx++)
      for (let cz = Math.floor(b.minZ / CELL); cz <= Math.floor(b.maxZ / CELL); cz++) {
        const k = ckey(cx, cz); let a = this.hash.get(k); if (!a) { a = []; this.hash.set(k, a); } a.push(b);
      }
  }
  query(x: number, z: number): AABB[] { return this.hash.get(ckey(Math.floor(x / CELL), Math.floor(z / CELL))) || []; }
  rect(cx: number, cz: number, w: number, d: number) { this.addBox({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 }); }

  // mountain guard rails / tunnel walls / summit end. returns push vector (toward road) or null
  railPush(x: number, z: number): { nx: number; nz: number; pen: number } | null {
    if (z > MZ0 - 40) return null;
    const p = projectRoad(x, z);
    if (p.t < 60) return null;
    const lim = p.t > TUN_T0 && p.t < TUN_T1 ? 10.6 : 10.9;
    if (p.t > MOUNT_LEN) return { nx: 0, nz: 1, pen: p.t - MOUNT_LEN };
    if (p.d > lim) {
      const s = roadSlope(p.zs);
      const l = Math.hypot(1, s);
      const nxr = 1 / l, nzr = -s / l; // road normal (to +x side)
      const sg = p.sd > 0 ? -1 : 1;
      return { nx: nxr * sg, nz: nzr * sg, pen: p.d - lim };
    }
    return null;
  }

  // ---- materials ----
  private mat(o: THREE.MeshStandardMaterialParameters, snow = 0) {
    const m = new THREE.MeshStandardMaterial(o);
    if (snow) snowable(m, snow);
    return m;
  }

  private buildGround() {
    const grassT = TX.grassTexture(); grassT.repeat.set(300, 300);
    const gm = this.mat({ color: 0x5f8a45, map: grassT, roughness: 1 }, 0.9);
    gm.polygonOffset = true; gm.polygonOffsetFactor = 4; gm.polygonOffsetUnits = 4;
    this.grassMats.push(gm);
    const big = 7000;
    const mk = (x0: number, x1: number, z0: number, z1: number) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, -0.05, (z0 + z1) / 2);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (x1 - x0) / 7000, uv.getY(i) * (z1 - z0) / 7000);
      const m = new THREE.Mesh(g, gm); m.receiveShadow = true; this.group.add(m);
    };
    const e = HALF + 10;
    mk(-big, -e, -big, big); mk(e, big, -big, big); mk(-e, e, e, big); mk(-e, e, -big, -e);
    // filler between the city edge and slabs
  }

  private buildRoads() {
    const roadT = TX.roadTexture(); roadT.anisotropy = 8;
    const mkRoad = (m: THREE.MeshStandardMaterialParameters, po: number) => {
      const mm = this.mat({ roughness: 0.92, metalness: 0, ...m }, 0.45);
      mm.polygonOffset = true; mm.polygonOffsetFactor = po; mm.polygonOffsetUnits = po;
      this.roadMats.push(mm); return mm;
    };
    const stripMat = mkRoad({ map: roadT }, -1);
    const interMat = mkRoad({ map: TX.intersectionTexture() }, -2);
    const zebraMat = mkRoad({ map: TX.zebraTexture(), transparent: true }, -4);
    const gs = new GB(), gi = new GB(), gz = new GB();
    const L = HALF + ROAD_HALF;
    for (let i = 0; i <= N_BLK; i++) {
      const c = lineC(i), rep = (2 * L) / 20;
      gs.quad([c - 10, 0.03, L], [c + 10, 0.03, L], [c + 10, 0.03, -L], [c - 10, 0.03, -L], [0, 1, 0], [0, 0, 1, 0, 1, rep, 0, rep], [1, 1, 1]);
      // E-W
      gs.quad([-L, 0.03, c + 10], [-L, 0.03, c - 10], [L, 0.03, c - 10], [L, 0.03, c + 10], [0, 1, 0], [0, 0, 1, 0, 1, rep, 0, rep], [1, 1, 1]);
    }
    for (let i = 0; i <= N_BLK; i++) for (let j = 0; j <= N_BLK; j++) {
      const cx = lineC(i), cz = lineC(j);
      gi.top(cx, 0.04, cz, 20, 20, [1, 1, 1], 0.1);
      // zebra crossings: 4 per intersection
      const zq = (x: number, z: number, w: number, d: number, rot: boolean) => {
        const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
        const u = rot ? [0, 0, 1, 0, 1, 1, 0, 1] : [0, 0, 0, 1, 1, 1, 1, 0];
        gz.quad([x0, 0.05, z1], [x1, 0.05, z1], [x1, 0.05, z0], [x0, 0.05, z0], [0, 1, 0], u, [1, 1, 1]);
      };
      zq(cx + 13, cz, 3, 20, false); zq(cx - 13, cz, 3, 20, false); zq(cx, cz + 13, 20, 3, true); zq(cx, cz - 13, 20, 3, true);
    }
    for (const [g, m, ro] of [[gs, stripMat, 0], [gi, interMat, 1], [gz, zebraMat, 2]] as [GB, THREE.Material, number][]) {
      const geo = g.build()!; const mesh = new THREE.Mesh(geo, m); mesh.receiveShadow = true; mesh.renderOrder = ro; this.group.add(mesh);
    }
  }

  private buildBlocks() {
    const concT = TX.concreteTexture(165); concT.repeat.set(1, 1);
    const concM = this.mat({ map: concT, vertexColors: true, roughness: 0.9 }, 0.8);
    const [cm, ce] = TX.facadeTextures('concrete');
    const [gmT, gme] = TX.facadeTextures('glass');
    const facC = this.mat({ map: cm, vertexColors: true, roughness: 0.82, metalness: 0.05, emissive: 0xffffff, emissiveMap: ce, emissiveIntensity: 0 });
    const facG = this.mat({ map: gmT, vertexColors: true, roughness: 0.12, metalness: 0.85, emissive: 0xffffff, emissiveMap: gme, emissiveIntensity: 0, envMapIntensity: 1.6 });
    this.facadeMats.push(facC, facG);
    this.signMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: true });
    const parkM = this.mat({ map: TX.grassTexture(), color: 0x6aa04a, roughness: 1 }, 0.9);
    parkM.map!.repeat.set(1, 1); this.grassMats.push(parkM);
    const gPark = new GB();
    const NC = 4;
    const chunks: { c: GB; f: GB; g: GB; s: GB }[] = [];
    for (let i = 0; i < NC * NC; i++) chunks.push({ c: new GB(), f: new GB(), g: new GB(), s: new GB() });
    const palC: V3[] = [[0.95, 0.93, 0.88], [0.82, 0.84, 0.88], [0.88, 0.7, 0.58], [1, 1, 1], [0.72, 0.76, 0.82], [0.92, 0.85, 0.7], [0.6, 0.62, 0.66]];
    const palG: V3[] = [[0.8, 0.95, 1], [0.85, 1, 0.95], [1, 0.9, 0.8], [0.75, 0.82, 1], [0.9, 0.9, 0.95]];
    const neon: V3[] = [[1, 0.1, 0.5], [0.1, 0.9, 1], [1, 0.8, 0.1], [0.5, 1, 0.2], [0.7, 0.3, 1], [1, 0.4, 0.1]];
    const pick = <T,>(a: T[]) => a[(rand() * a.length) | 0];

    const tower = (ch: typeof chunks[0], cx: number, cz: number, w: number, d: number, y0: number, h: number, glass: boolean) => {
      const col = glass ? pick(palG) : pick(palC);
      const gb = glass ? ch.g : ch.f;
      gb.facade(cx, cz, w, d, y0, h, col, Math.floor(rand() * 8) / 8, Math.floor(rand() * 16) / 16);
      ch.c.top(cx, y0 + h + 0.05, cz, w, d, [0.45, 0.45, 0.47], 0.12);
    };

    for (let bj = 0; bj < N_BLK; bj++) for (let bi = 0; bi < N_BLK; bi++) {
      if (bj === RIVER_J) continue;
      const cx = lineC(bi) + PITCH / 2, cz = lineC(bj) + PITCH / 2;
      const ch = chunks[(bi >> 2) * NC + (bj >> 2)];
      const dist = Math.max(Math.abs(bi - 7.5), Math.abs(bj - 7.5));
      // slab
      ch.c.box(cx, 0, cz, 120, 0.15, 120, [0.7, 0.7, 0.7], 0.1);
      const park = dist > 2.6 && rand() < 0.07;
      if (park) {
        gPark.top(cx, 0.17, cz, 108, 108, [1, 1, 1], 0.07);
        this.parkCenters.push({ x: cx, z: cz });
        continue;
      }
      const down = dist <= 2.6, mid = dist <= 4.6;
      const n = down ? 2 : 3, lot = 108 / n;
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        if (!down && rand() < 0.07) continue;
        const lx = cx - 54 + lot * (a + 0.5), lz = cz - 54 + lot * (b + 0.5);
        const centerBias = clamp(1 - dist / 3.2, 0, 1);
        let h: number, w = lot - (down ? 6 : 8) - rand() * 6, d = lot - (down ? 6 : 8) - rand() * 6;
        const glass = rand() < (down ? 0.65 : mid ? 0.28 : 0.06);
        if (down) {
          h = 90 + rand() * 120 + centerBias * rand() * 190;
          if (bi >= 7 && bi <= 8 && bj >= 7 && bj <= 8 && a === 0 && b === 0) h += 120;
          const ph = 14 + rand() * 10;
          tower(ch, lx, lz, w, d, 0, ph, false);
          const tw = w * (0.62 + rand() * 0.2), td = d * (0.62 + rand() * 0.2);
          const ox = (rand() - 0.5) * (w - tw), oz = (rand() - 0.5) * (d - td);
          if (rand() < 0.45) { // stepped
            tower(ch, lx + ox, lz + oz, tw, td, ph, h * 0.62 - ph, glass);
            tower(ch, lx + ox, lz + oz, tw * 0.68, td * 0.68, h * 0.62, h * 0.38, glass);
          } else tower(ch, lx + ox, lz + oz, tw, td, ph, h - ph, glass);
          if (h > 220) { ch.s.box(lx + ox, h, lz + oz, 0.6, 18, 0.6, [0.6, 0.6, 0.6]); ch.s.box(lx + ox, h + 17, lz + oz, 1.4, 1.4, 1.4, [1, 0.1, 0.1]); }
        } else if (mid) {
          h = 24 + rand() * 55 + centerBias * rand() * 40;
          tower(ch, lx, lz, w, d, 0, h, glass);
        } else {
          h = 9 + rand() * 24;
          tower(ch, lx, lz, w, d, 0, h, glass);
        }
        this.rect(lx, lz, w, d);
        // neon signs on street-facing walls
        if ((down || mid) && rand() < 0.75) {
          const k = 1 + ((rand() * 2) | 0);
          for (let s = 0; s < k; s++) {
            const face = (rand() * 4) | 0, sw = 4 + rand() * 6, sy = 3.5 + rand() * (down ? 14 : 8), sh = 1.2 + rand() * 1.8;
            const c = pick(neon); const off = 0.12;
            const u = (rand() - 0.5) * 0.5;
            if (face === 0) ch.s.quad([lx + u * w - sw / 2, sy, lz + d / 2 + off], [lx + u * w + sw / 2, sy, lz + d / 2 + off], [lx + u * w + sw / 2, sy + sh, lz + d / 2 + off], [lx + u * w - sw / 2, sy + sh, lz + d / 2 + off], [0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], c);
            else if (face === 1) ch.s.quad([lx + u * w + sw / 2, sy, lz - d / 2 - off], [lx + u * w - sw / 2, sy, lz - d / 2 - off], [lx + u * w - sw / 2, sy + sh, lz - d / 2 - off], [lx + u * w + sw / 2, sy + sh, lz - d / 2 - off], [0, 0, -1], [0, 0, 1, 0, 1, 1, 0, 1], c);
            else if (face === 2) ch.s.quad([lx + w / 2 + off, sy, lz + u * d + sw / 2], [lx + w / 2 + off, sy, lz + u * d - sw / 2], [lx + w / 2 + off, sy + sh, lz + u * d - sw / 2], [lx + w / 2 + off, sy + sh, lz + u * d + sw / 2], [1, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1], c);
            else ch.s.quad([lx - w / 2 - off, sy, lz + u * d - sw / 2], [lx - w / 2 - off, sy, lz + u * d + sw / 2], [lx - w / 2 - off, sy + sh, lz + u * d + sw / 2], [lx - w / 2 - off, sy + sh, lz + u * d - sw / 2], [-1, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1], c);
          }
        }
      }
    }
    for (const ch of chunks) {
      for (const [gb, m, cast] of [[ch.c, concM, true], [ch.f, facC, true], [ch.g, facG, true], [ch.s, this.signMat, false]] as [GB, THREE.Material, boolean][]) {
        const geo = gb.build(); if (!geo) continue;
        const mesh = new THREE.Mesh(geo, m); mesh.castShadow = cast; mesh.receiveShadow = m === concM; this.group.add(mesh);
      }
    }
    const pg = gPark.build();
    if (pg) { const pm = new THREE.Mesh(pg, parkM); pm.receiveShadow = true; this.group.add(pm); }
  }

  private buildRiver() {
    const st = new GB(), em = new GB();
    const conc = this.mat({ map: TX.concreteTexture(150), vertexColors: true, roughness: 0.9 }, 0.5);
    const W = HALF + 10;
    // water & bed
    const wt = TX.waterNormal(); wt.repeat.set((2 * W) / 14, (RIVER_Z1 - RIVER_Z0) / 14); this.waterTex = wt;
    this.water = new THREE.MeshStandardMaterial({ color: 0x0f3b55, roughness: 0.06, metalness: 0.35, normalMap: wt, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 1.5 });
    const wg = new THREE.PlaneGeometry(2 * W, RIVER_Z1 - RIVER_Z0); wg.rotateX(-Math.PI / 2);
    const wm = new THREE.Mesh(wg, this.water); wm.position.set(0, -1.6, (RIVER_Z0 + RIVER_Z1) / 2); this.group.add(wm);
    const bed = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: 0x2a2a22, roughness: 1 })); bed.position.set(0, -8, (RIVER_Z0 + RIVER_Z1) / 2); this.group.add(bed);
    const zc = (RIVER_Z0 + RIVER_Z1) / 2, zl = RIVER_Z1 - RIVER_Z0;
    const gr: V3 = [0.62, 0.62, 0.6];
    st.box(-W, -9, zc, 2, 10, zl, gr); st.box(W, -9, zc, 2, 10, zl, gr);
    // bank walls between roads
    for (let k = 0; k < N_BLK; k++) {
      const xa = lineC(k) + ROAD_HALF, xb = lineC(k + 1) - ROAD_HALF, xc = (xa + xb) / 2, wl = xb - xa;
      for (const zz of [RIVER_Z0 + 0.6, RIVER_Z1 - 0.6]) { st.box(xc, -9, zz, wl, 10.2, 1.2, gr); this.rect(xc, zz, wl, 1.2); }
    }
    // bridges
    const cables: number[] = [];
    for (let i = 0; i <= N_BLK; i++) {
      const cx = lineC(i);
      st.box(cx, -1.8, zc, 20.6, 1.8, zl, [0.55, 0.55, 0.55]);
      for (const sx of [-1, 1]) { st.box(cx + sx * 10.3, 0, zc, 0.6, 1.0, zl, [0.78, 0.78, 0.76]); this.rect(cx + sx * 10.4, zc, 1.2, zl); }
      for (const zz of [zc - 38, zc, zc + 38]) st.box(cx, -9, zz, 6, 8, 3, gr);
      if (i === 8) {
        for (const sx of [-1, 1]) {
          st.box(cx + sx * 14, 0, zc, 3.4, 78, 4.5, [0.8, 0.8, 0.82]);
          for (let z = RIVER_Z0 + 6; z <= RIVER_Z1 - 6; z += 6) {
            cables.push(cx + sx * 14, 74, zc, cx + sx * 10.3, 1, z);
          }
        }
        st.box(cx, 70, zc, 31, 3, 4.5, [0.8, 0.8, 0.82]);
        em.box(cx, 77.8, zc, 3.5, 0.4, 4.6, [1, 0.2, 0.2]);
      }
    }
    // streets lights glowing under bridges skipped
    const geo = st.build()!; const mesh = new THREE.Mesh(geo, conc); mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh);
    const eg = em.build(); if (eg) this.group.add(new THREE.Mesh(eg, new THREE.MeshBasicMaterial({ vertexColors: true })));
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cables, 3));
    this.group.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0xd0d0d4 })));
    // collisions for towers
    for (const sx of [-1, 1]) this.rect(lineC(8) + sx * 14, zc, 3.4, 4.5);
  }

  private buildMountain() {
    const step = this.q.terrainStep;
    const x0 = -1800, x1 = 1800, z0 = -4000, z1 = -(HALF + 20);
    const nx = Math.round((x1 - x0) / step), nz = Math.round((z1 - z0) / step);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2), col = new Float32Array((nx + 1) * (nz + 1) * 3);
    const hs = new Float32Array((nx + 1) * (nz + 1));
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = x0 + (i / nx) * (x1 - x0), z = z0 + (j / nz) * (z1 - z0);
      const k = j * (nx + 1) + i;
      const h = terrainHeight(x, z); hs[k] = h;
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; uv[k * 2] = i / nx * 400; uv[k * 2 + 1] = j / nz * 260;
    }
    const idx: number[] = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const nor = g.attributes.normal;
    for (let k = 0; k < hs.length; k++) {
      const h = hs[k], slope = 1 - nor.getY(k);
      const n = fbm(pos[k * 3] * 0.02, pos[k * 3 + 2] * 0.02, 2);
      let r = 0.28 + n * 0.1, gg = 0.42 + n * 0.1, b = 0.18;
      if (h > 70) { const t = smoothstep(70, 150, h); r = r * (1 - t) + 0.14 * t; gg = gg * (1 - t) + 0.26 * t; b = b * (1 - t) + 0.12 * t; }
      const rock = smoothstep(0.12, 0.3, slope) + smoothstep(170, 250, h) * 0.8;
      const rk = clamp(rock, 0, 1);
      r = r * (1 - rk) + (0.42 + n * 0.1) * rk; gg = gg * (1 - rk) + (0.4 + n * 0.08) * rk; b = b * (1 - rk) + (0.37 + n * 0.08) * rk;
      const sn = smoothstep(255 + n * 40, 300 + n * 40, h) * (1 - smoothstep(0.35, 0.6, slope) * 0.7);
      r = r * (1 - sn) + 0.95 * sn; gg = gg * (1 - sn) + 0.96 * sn; b = b * (1 - sn) + 0.98 * sn;
      col[k * 3] = r; col[k * 3 + 1] = gg; col[k * 3 + 2] = b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const dt = TX.detailTexture();
    const tm = this.mat({ vertexColors: true, map: dt, roughness: 1 }, 0.9);
    const terrain = new THREE.Mesh(g, tm); terrain.receiveShadow = true; this.group.add(terrain);
    this.terrainMat = tm;

    // road ribbon
    const roadT = TX.roadTexture();
    const rm = this.mat({ map: roadT, roughness: 0.92 }, 0.45);
    rm.polygonOffset = true; rm.polygonOffsetFactor = -1; rm.polygonOffsetUnits = -1; this.roadMats.push(rm);
    const rp: number[] = [], ru: number[] = [], ri: number[] = [], rn: number[] = [];
    const rails = new GB();
    const metal: V3 = [0.7, 0.72, 0.75];
    const steps = Math.floor(MOUNT_LEN / 4);
    for (let s = 0; s <= steps; s++) {
      const t = s * 4, z = -(t + 1130);
      const cx = roadX(z), sl = roadSlope(z), l = Math.hypot(1, sl);
      const nxr = 1 / l, nzr = -sl / l; const y = roadH(t) + 0.05;
      rp.push(cx - nxr * 10, y, z - nzr * 10, cx + nxr * 10, y, z + nzr * 10);
      ru.push(0, t / 20, 1, t / 20); rn.push(0, 1, 0, 0, 1, 0);
      if (s < steps) { const o = s * 2; ri.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
    // winding: ensure upward normal -> test sign
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2));
    rg.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3)); rg.setIndex(ri);
    // check orientation of first triangle
    { const ax = rp[0], az = rp[2], bx = rp[3], bz = rp[5], cx2 = rp[6], cz2 = rp[8]; const cr = (bx - ax) * (cz2 - az) - (bz - az) * (cx2 - ax); if (cr > 0) { const f = ri.slice(); for (let q = 0; q < f.length; q += 3) { const t = f[q + 1]; f[q + 1] = f[q + 2]; f[q + 2] = t; } rg.setIndex(f); } }
    const rmesh = new THREE.Mesh(rg, rm); rmesh.receiveShadow = true; this.group.add(rmesh);
    // guard rails + posts
    for (let s = 15; s < steps; s++) {
      const t0 = s * 4, t1 = t0 + 4;
      if ((t0 > TUN_T0 - 5 && t0 < TUN_T1 + 5)) continue;
      for (const sd of [-1, 1]) {
        const pts = [t0, t1].map((t) => {
          const z = -(t + 1130), cx = roadX(z), sl = roadSlope(z), l = Math.hypot(1, sl);
          return { x: cx + (sd * 10.8) / l, z: z + (-sl * sd * 10.8) / l, y: roadH(t) };
        });
        const [a, b] = pts;
        rails.quad([a.x, a.y + 0.55, a.z], [b.x, b.y + 0.55, b.z], [b.x, b.y + 0.95, b.z], [a.x, a.y + 0.95, a.z], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], metal);
        rails.quad([a.x, a.y + 0.95, a.z], [b.x, b.y + 0.95, b.z], [b.x, b.y + 0.55, b.z], [a.x, a.y + 0.55, a.z], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], metal);
        if (s % 2 === 0) rails.box(a.x, a.y, a.z, 0.14, 0.95, 0.14, [0.5, 0.5, 0.52]);
      }
    }
    const rl = rails.build()!;
    const rlm = new THREE.Mesh(rl, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide }));
    rlm.castShadow = true; this.group.add(rlm);
    // summit platform / barrier
    const st = new GB(); const zEnd = -(MOUNT_LEN + 1130), yE = roadH(MOUNT_LEN);
    st.box(0, yE, zEnd - 1, 24, 1.4, 1.2, [0.8, 0.2, 0.2]);
    const bar = new THREE.Mesh(st.build()!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })); this.group.add(bar);
    // tunnel
    this.buildTunnel();
    // mountain trees
    const cnt = Math.floor(2200 * this.q.trees);
    this.mountTrees = [];
    for (let i = 0; i < cnt; i++) {
      const x = (rand() - 0.5) * 2600, z = -1300 - rand() * 2500;
      const p = projectRoad(x, z);
      if (p.d < 26) continue;
      const h = terrainHeight(x, z);
      if (h > 175 || h < 2) continue;
      if (fbm(x * 0.01, z * 0.01, 2) < 0.4) continue;
      this.mountTrees.push({ x, y: h, z, s: 0.8 + rand() * 1.6 });
    }
  }
  terrainMat!: THREE.MeshStandardMaterial;
  mountTrees: { x: number; y: number; z: number; s: number }[] = [];

  private buildTunnel() {
    const R = 11.5, sy = 0.62, len = TUN_T1 - TUN_T0;
    const zMid = -(HALF + (TUN_T0 + TUN_T1) / 2), yb = roadH((TUN_T0 + TUN_T1) / 2);
    const ct = TX.concreteTexture(170); ct.repeat.set(6, 25);
    const inner = new THREE.CylinderGeometry(R, R, len, 28, 1, true, Math.PI / 2, Math.PI); inner.rotateX(Math.PI / 2); inner.scale(1, sy, 1);
    const im = new THREE.MeshStandardMaterial({ map: ct, color: 0xb9b4a8, roughness: 0.9, side: THREE.BackSide, emissive: 0x6f6a5d, emissiveIntensity: 0.55 });
    const mi = new THREE.Mesh(inner, im); mi.position.set(0, yb, zMid); this.group.add(mi);
    // mound
    const R2 = 26;
    const mound = new THREE.CylinderGeometry(R2, R2, len, 28, 1, true, Math.PI / 2, Math.PI); mound.rotateX(Math.PI / 2); mound.scale(1, 0.5, 1);
    const mm = new THREE.Mesh(mound, this.mat({ color: 0x5c7a45, map: TX.detailTexture(), roughness: 1 }, 0.9)); mm.position.set(0, yb - 0.05, zMid); mm.castShadow = true; this.group.add(mm);
    // portals
    const sh = new THREE.Shape(); const H2 = R2 * 0.5;
    sh.moveTo(-R2, -1); sh.lineTo(R2, -1); sh.lineTo(R2, 0);
    for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI; sh.lineTo(R2 * Math.cos(a), H2 * Math.sin(a)); }
    sh.lineTo(-R2, -1);
    const hole = new THREE.Path(); hole.moveTo(-R, -0.8);
    hole.lineTo(R, -0.8); hole.lineTo(R, 0);
    for (let i = 0; i <= 24; i++) { const a = (i / 24) * Math.PI; hole.lineTo(R * Math.cos(a), R * sy * Math.sin(a)); }
    hole.lineTo(-R, -0.8);
    sh.holes.push(hole);
    const pg = new THREE.ExtrudeGeometry(sh, { depth: 1.5, bevelEnabled: false });
    const pmat = new THREE.MeshStandardMaterial({ map: ct, color: 0xa8a39a, roughness: 0.9 });
    for (const sgn of [-1, 1]) {
      const p = new THREE.Mesh(pg, pmat); p.position.set(0, yb, zMid + sgn * (len / 2) - (sgn > 0 ? 1.5 : 0)); p.castShadow = true; this.group.add(p);
    }
    // ceiling lights
    const lg = new GB();
    for (const sx of [-1, 1]) lg.box(sx * 4.5, yb + 6.3, zMid, 0.5, 0.12, len - 2, [1, 0.95, 0.8]);
    this.group.add(new THREE.Mesh(lg.build()!, new THREE.MeshBasicMaterial({ vertexColors: true })));
    // kerb lights
    const kg = new GB();
    for (let z = -len / 2 + 4; z < len / 2; z += 8) for (const sx of [-1, 1]) kg.box(sx * 10.8, yb + 0.4, zMid + z, 0.15, 0.1, 1.5, [1, 0.5, 0.1]);
    this.group.add(new THREE.Mesh(kg.build()!, new THREE.MeshBasicMaterial({ vertexColors: true })));
  }

  lampMesh!: THREE.InstancedMesh;
  private buildLamps() {
    const pole = new THREE.CylinderGeometry(0.1, 0.16, 9, 6); pole.translate(0, 4.5, 0);
    const arm = new THREE.BoxGeometry(2.6, 0.12, 0.12); arm.translate(1.2, 9, 0);
    const pg = mergeGeometries([pole, arm])!;
    const lm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x555a60, metalness: 0.6, roughness: 0.5 }), 1200);
    const hg = new THREE.BoxGeometry(0.9, 0.12, 0.35); hg.translate(2.4, 8.92, 0);
    this.lampHead = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const hm = new THREE.InstancedMesh(hg, this.lampHead, 1200);
    const poolG = new THREE.PlaneGeometry(26, 26); poolG.rotateX(-Math.PI / 2); poolG.translate(2.4, 0.06, 0);
    this.poolMat = new THREE.MeshBasicMaterial({ map: TX.glowTexture('rgba(255,210,140,0.9)', 'rgba(255,210,140,0)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    const pm = new THREE.InstancedMesh(poolG, this.poolMat, 1200);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    let n = 0;
    const add = (x: number, z: number, ang: number) => {
      if (n >= 1200) return;
      e.set(0, ang, 0); q.setFromEuler(e); m.compose(new THREE.Vector3(x, 0.12, z), q, one);
      lm.setMatrixAt(n, m); hm.setMatrixAt(n, m); pm.setMatrixAt(n, m); n++;
    };
    let alt = 1;
    for (let i = 0; i <= N_BLK; i++) for (let j = 0; j < N_BLK; j++) for (const o of [32, 100]) {
      alt = -alt;
      // N-S
      add(lineC(i) + alt * 11, lineC(j) + o, alt > 0 ? Math.PI : 0);
      // E-W
      add(lineC(j) + o, lineC(i) + alt * 11, alt > 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    lm.count = hm.count = pm.count = n;
    lm.castShadow = false; lm.frustumCulled = false; hm.frustumCulled = false; pm.frustumCulled = false;
    this.group.add(lm, hm, pm);
  }

  private buildTrafficLights() {
    const poleG = new THREE.CylinderGeometry(0.12, 0.14, 6, 6); poleG.translate(0, 3, 0);
    const pm = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.6 }), 289 * 4);
    const l0g = new THREE.BoxGeometry(0.5, 1.3, 0.22); l0g.translate(0, 5.2, 0);
    const l1g = new THREE.BoxGeometry(0.22, 1.3, 0.5); l1g.translate(0, 5.2, 0);
    this.lens0 = new THREE.MeshBasicMaterial({ color: 0x00ff55 });
    this.lens1 = new THREE.MeshBasicMaterial({ color: 0xff2200 });
    const a = new THREE.InstancedMesh(l0g, this.lens0, 289 * 4), b = new THREE.InstancedMesh(l1g, this.lens1, 289 * 4);
    const m = new THREE.Matrix4(); let n = 0;
    for (let i = 0; i <= N_BLK; i++) for (let j = 0; j <= N_BLK; j++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      m.makeTranslation(lineC(i) + sx * 11.6, 0.1, lineC(j) + sz * 11.6);
      pm.setMatrixAt(n, m); a.setMatrixAt(n, m); b.setMatrixAt(n, m); n++;
    }
    a.frustumCulled = b.frustumCulled = pm.frustumCulled = false;
    this.group.add(pm, a, b);
  }

  private buildTrees() {
    const trunk = new THREE.CylinderGeometry(0.18, 0.26, 2.6, 5); trunk.translate(0, 1.3, 0);
    const c1 = new THREE.ConeGeometry(1.9, 3.4, 6); c1.translate(0, 4, 0);
    const c2 = new THREE.ConeGeometry(1.4, 2.8, 6); c2.translate(0, 5.8, 0);
    const parts = [trunk, c1, c2].map((g, i) => {
      const q = g.toNonIndexed(); q.deleteAttribute('uv');
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      const col = i === 0 ? [0.3, 0.2, 0.1] : [0.55, 0.85, 0.5];
      for (let k = 0; k < n; k++) { c[k * 3] = col[0]; c[k * 3 + 1] = col[1]; c[k * 3 + 2] = col[2]; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3)); return q;
    });
    const tg = mergeGeometries(parts)!;
    this.treeMat = this.mat({ vertexColors: true, roughness: 0.9 }, 0.85);
    const spots: { x: number; y: number; z: number; s: number }[] = [];
    const tq = this.q.trees;
    // sidewalk trees
    for (let i = 0; i <= N_BLK; i++) for (let j = 0; j < N_BLK; j++) {
      if (rand() > tq + 0.1) continue;
      const sd = rand() < 0.5 ? -1 : 1;
      for (const o of [48, 98]) {
        if (rand() > tq) continue;
        if (j === RIVER_J && false) continue;
        spots.push({ x: lineC(i) + sd * 14.2, y: 0.12, z: lineC(j) + o, s: 0.7 + rand() * 0.4 });
        if (j !== RIVER_J - 0 && rand() < 0.8) spots.push({ x: lineC(j) + o, y: 0.12, z: lineC(i) - sd * 14.2, s: 0.7 + rand() * 0.4 });
      }
    }
    // remove those on river band
    const filtered = spots.filter((s) => !(s.z > RIVER_Z0 - 8 && s.z < RIVER_Z1 + 8 && Math.abs(s.x) < HALF + 20));
    // parks
    for (const p of this.parkCenters) for (let k = 0; k < 40 * tq; k++) filtered.push({ x: p.x + (rand() - 0.5) * 100, y: 0.17, z: p.z + (rand() - 0.5) * 100, s: 0.9 + rand() * 0.9 });
    // outskirts
    for (let k = 0; k < 900 * tq; k++) {
      const x = (rand() - 0.5) * 5000, z = -1300 + rand() * 3000 - 400;
      if (Math.abs(x) < HALF + 60 && Math.abs(z) < HALF + 60) continue;
      if (z < MZ0) continue;
      if (Math.abs(z) < HALF + 60 && Math.abs(x) < HALF + 60) continue;
      filtered.push({ x, y: -0.05, z, s: 0.9 + rand() * 1.2 });
    }
    const all = filtered.concat(this.mountTrees);
    const im = new THREE.InstancedMesh(tg, this.treeMat, all.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
    all.forEach((t, i) => {
      e.set(0, rand() * 6.28, 0); q.setFromEuler(e);
      m.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.s, t.s * (0.9 + rand() * 0.4), t.s));
      im.setMatrixAt(i, m);
      col.setHSL(0.27 + rand() * 0.08, 0.45, 0.28 + rand() * 0.12); im.setColorAt(i, col);
    });
    im.castShadow = false; im.frustumCulled = false; this.group.add(im);
  }

  // ---- per-frame ----
  update(time: number, night: number, wet: number, snow: number) {
    const cyc = time % 32;
    this.signalPhase = cyc < 14 ? 0 : cyc < 16 ? -1 : cyc < 30 ? 1 : -1;
    const g = new THREE.Color(0x00ff55), r = new THREE.Color(0xff2200);
    this.lens0.color.copy(this.signalPhase === 0 ? g : r);
    this.lens1.color.copy(this.signalPhase === 1 ? g : r);
    for (const m of this.facadeMats) m.emissiveIntensity = night * 1.5;
    this.signMat.color.setScalar(0.25 + night * 0.9);
    this.lampHead.color.setRGB(0.15 + night * 0.9, 0.12 + night * 0.7, 0.08 + night * 0.4);
    this.poolMat.opacity = night * 0.55 * (1 - snow * 0.2);
    snowU.value = snow;
    for (const m of this.roadMats) { m.roughness = 0.92 - wet * 0.68; m.metalness = wet * 0.25; }
    this.waterTex.offset.set(time * 0.01, time * 0.015);
  }
}

export function trafficLightGreen(world: World, axis: number) { return world.signalPhase === axis; }
