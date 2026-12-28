import * as THREE from 'three';
import { CARS } from './config';
import { HALF, LANE, N_BLK, PITCH, RIVER_J, clamp, lineC } from './terrain';
import { TRAFFIC_COLORS, TRAFFIC_KINDS, makeTrafficMaterial, trafficGeometry } from './carModel';
import { World } from './world';
import { Vehicle } from './vehicle';

const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export class TCar {
  mesh: THREE.Mesh;
  x = 0; z = 0; yaw = 0; speed = 0; cruise = 14;
  axis = 0; dir = 1; idx = 0; turn = 0; decided = -1; pendingK = -1;
  hitT = 0; len = 4.5; wid = 1.85; vx = 0; vz = 0; honk = 0;
  get pos() { return this; }
  kin = { bump: (nx: number, nz: number, impact: number) => { this.hitT = 2.5; this.speed *= 0.3; this.x += nx * 0.1; this.z += nz * 0.1; void impact; } };
  constructor(mesh: THREE.Mesh, spec: { L: number; W: number }) { this.mesh = mesh; this.len = spec.L; this.wid = spec.W; }
  circles(out: number[]) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), o = this.len * 0.3, r = this.wid * 0.51;
    out.length = 0;
    for (const k of [-1, 0, 1]) out.push(this.x + fx * o * k, this.z + fz * o * k, r);
    return out;
  }
}

interface PNode { i: number; j: number; sx: number; sz: number }
const nodeOk = (n: PNode) => {
  if (n.i < 0 || n.i > N_BLK || n.j < 0 || n.j > N_BLK) return false;
  if (n.i === 0 && n.sx < 0) return false; if (n.i === N_BLK && n.sx > 0) return false;
  if (n.j === 0 && n.sz < 0) return false; if (n.j === N_BLK && n.sz > 0) return false;
  if (n.j === RIVER_J && n.sz > 0) return false; if (n.j === RIVER_J + 1 && n.sz < 0) return false;
  return true;
};
const npos = (n: PNode) => [lineC(n.i) + 13 * n.sx, lineC(n.j) + 13 * n.sz];

interface Ped { a: PNode; b: PNode; t: number; len: number; speed: number; wait: number; x: number; z: number; yaw: number; ph: number; col: THREE.Color; crossing: boolean }

export class Traffic {
  cars: TCar[] = [];
  peds: Ped[] = [];
  mat = makeTrafficMaterial();
  maxCars: number; maxPeds: number;
  torso: THREE.InstancedMesh; rest: THREE.InstancedMesh;
  private cast: boolean;
  enabled = true;
  time = 0;

  constructor(private scene: THREE.Scene, private world: World, maxCars: number, maxPeds: number, cast: boolean) {
    this.maxCars = maxCars; this.maxPeds = maxPeds; this.cast = cast;
    const tg = new THREE.BoxGeometry(0.42, 0.62, 0.24); tg.translate(0, 1.15, 0);
    const arm = new THREE.BoxGeometry(0.62, 0.12, 0.14); arm.translate(0, 1.38, 0);
    const tm = THREE.BufferGeometry.prototype; void tm;
    const merged = mergeSimple([tg, arm]);
    this.torso = new THREE.InstancedMesh(merged, new THREE.MeshStandardMaterial({ roughness: 0.8 }), maxPeds);
    const head = new THREE.SphereGeometry(0.11, 8, 6); head.translate(0, 1.6, 0);
    const legs = new THREE.BoxGeometry(0.3, 0.84, 0.18); legs.translate(0, 0.42, 0);
    const restG = mergeSimple([head, legs], [[0.85, 0.65, 0.52], [0.15, 0.16, 0.22]]);
    this.rest = new THREE.InstancedMesh(restG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), maxPeds);
    this.torso.count = 0; this.rest.count = 0;
    this.torso.frustumCulled = false; this.rest.frustumCulled = false;
    this.torso.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(maxPeds * 3), 3);
    scene.add(this.torso, this.rest);
  }

  private spawnCar(px: number, pz: number, others: { x: number; z: number }[]) {
    for (let tries = 0; tries < 8; tries++) {
      const axis = Math.random() < 0.5 ? 0 : 1, dir = Math.random() < 0.5 ? 1 : -1;
      const perp = axis === 0 ? px : pz, along = axis === 0 ? pz : px;
      const cands: number[] = [];
      for (let k = 0; k <= N_BLK; k++) if (Math.abs(lineC(k) - perp) < 420) cands.push(k);
      if (!cands.length) return;
      const idx = cands[(Math.random() * cands.length) | 0];
      let p = along + (Math.random() * 2 - 1) * 460;
      p = clamp(p, -HALF + 30, HALF - 30);
      const m = (((p + HALF) % PITCH) + PITCH) % PITCH;
      if (m < 24 || m > PITCH - 24) continue;
      const lane = lineC(idx) + (axis === 0 ? -dir * LANE : dir * LANE);
      const x = axis === 0 ? lane : p, z = axis === 0 ? p : lane;
      const d = Math.hypot(x - px, z - pz);
      if (d < 110 || d > 480) continue;
      if (others.some((o) => Math.hypot(o.x - x, o.z - z) < 12)) continue;
      const kind = TRAFFIC_KINDS[(Math.random() * TRAFFIC_KINDS.length) | 0];
      const spec = CARS.find((c) => c.id === kind)!;
      const mesh = new THREE.Mesh(trafficGeometry(kind, (Math.random() * TRAFFIC_COLORS.length) | 0), this.mat);
      mesh.castShadow = this.cast; mesh.frustumCulled = true;
      const c = new TCar(mesh, spec);
      c.axis = axis; c.dir = dir; c.idx = idx; c.x = x; c.z = z; c.yaw = axis === 0 ? (dir > 0 ? 0 : Math.PI) : dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      c.cruise = 10 + Math.random() * 7; c.speed = c.cruise * 0.8;
      this.scene.add(mesh); this.cars.push(c); return;
    }
  }

  private removeCar(i: number) { const c = this.cars[i]; this.scene.remove(c.mesh); this.cars.splice(i, 1); }

  clear() { while (this.cars.length) this.removeCar(0); this.peds.length = 0; this.torso.count = 0; this.rest.count = 0; }

  update(dt: number, player: Vehicle, others: Vehicle[]) {
    this.time += dt;
    const px = player.pos.x, pz = player.pos.z;
    const inCity = Math.abs(px) < HALF + 150 && Math.abs(pz) < HALF + 150;
    const want = this.enabled && inCity ? this.maxCars : 0;
    // spawn / despawn
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (Math.hypot(c.x - px, c.z - pz) > 620 || !this.enabled || Math.abs(c.x) > HALF + 40 || Math.abs(c.z) > HALF + 40) this.removeCar(i);
    }
    if (this.cars.length < want) { for (let k = 0; k < 2 && this.cars.length < want; k++) this.spawnCar(px, pz, this.cars); }
    const obst: { x: number; z: number; v: number; yaw: number; len: number }[] = [];
    for (const o of [player, ...others]) obst.push({ x: o.pos.x, z: o.pos.z, v: o.speed, yaw: o.yaw, len: o.stats.len });
    for (const c of this.cars) {
      this.driveCar(c, dt, obst);
    }
    this.updatePeds(dt, player, others);
  }

  private driveCar(c: TCar, dt: number, extern: { x: number; z: number; v: number; yaw: number; len: number }[]) {
    const dirx = c.axis === 1 ? c.dir : 0, dirz = c.axis === 0 ? c.dir : 0;
    const p = c.axis === 0 ? c.z : c.x;
    const lineLat = lineC(c.idx) + (c.axis === 0 ? -c.dir * LANE : c.dir * LANE);
    // next intersection
    const rel = (p - lineC(0)) / PITCH;
    const k = c.dir > 0 ? Math.floor(rel + 1e-6) + 1 : Math.ceil(rel - 1e-6) - 1;
    const ds = Math.abs(lineC(k) - p);
    if (c.decided !== k * 10 + c.axis && ds < 40) {
      c.decided = k * 10 + c.axis;
      const opts: number[] = [];
      const straightOk = k + c.dir >= 0 && k + c.dir <= N_BLK && k >= 0 && k <= N_BLK;
      if (straightOk) opts.push(0, 0, 0, 0);
      // right turn dir along new axis
      const rNew = c.axis === 0 ? -c.dir : c.dir; // right vector component along new axis
      if (k >= 0 && k <= N_BLK) {
        if (c.idx + rNew >= 0 && c.idx + rNew <= N_BLK) opts.push(1, 1);
        if (c.idx - rNew >= 0 && c.idx - rNew <= N_BLK) opts.push(2, 2);
      }
      c.turn = opts.length ? opts[(Math.random() * opts.length) | 0] : 0;
      c.pendingK = k;
      if (!opts.length) { c.hitT = 99; }
    }
    // apply the turn near the junction
    if (c.turn && c.pendingK === k && ((c.turn === 1 && ds < 9) || (c.turn === 2 && ds < 5))) {
      const rNew = c.axis === 0 ? -c.dir : c.dir;
      const nd = c.turn === 1 ? rNew : -rNew;
      const newIdx = k, newAxis = 1 - c.axis;
      c.axis = newAxis; c.dir = nd; c.idx = newIdx; c.turn = 0; c.pendingK = -1;
      c.decided = -1;
    } else if (c.turn === 0 && c.pendingK === k && ds < 4) { c.pendingK = -1; }
    // pursuit
    const ax = c.axis, dr = c.dir;
    const pp = ax === 0 ? c.z : c.x;
    const lat = lineC(c.idx) + (ax === 0 ? -dr * LANE : dr * LANE);
    void lineLat; void dirx; void dirz;
    const look = 6 + c.speed * 0.45;
    const tx = ax === 0 ? lat : pp + dr * look, tz = ax === 0 ? pp + dr * look : lat;
    const want = Math.atan2(tx - c.x, tz - c.z);
    const err = wrap(want - c.yaw);
    const maxR = Math.max(0.2, c.speed / 3.8);
    c.yaw += clamp(err * 3, -maxR, maxR) * dt;
    // target speed
    let tv = c.cruise;
    const k2 = c.axis === (ax) ? k : k;
    if (c.turn) tv = Math.min(tv, ds < 32 ? 6.5 : tv);
    // signal
    const ph = this.world.signalPhase;
    if ((ph !== ax) && ds > 11.5 && ds < 11.5 + c.speed * c.speed / 7 + 8 && !(c.turn === 1 && ph === -1 && false)) tv = Math.min(tv, Math.max(0, (ds - 12.5) * 0.9));
    void k2;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const chk = (ox: number, oz: number, olen: number) => {
      const rx = ox - c.x, rz = oz - c.z, al = rx * fx + rz * fz, la = rx * fz - rz * fx;
      if (al > 0 && al < 7 + c.speed * 1.7 && Math.abs(la) < 2.5) tv = Math.min(tv, Math.max(0, (al - (c.len + olen) / 2 - 1.5) * 0.75));
    };
    for (const o of this.cars) if (o !== c) chk(o.x, o.z, o.len);
    for (const o of extern) chk(o.x + Math.sin(o.yaw) * o.v * 0.3, o.z + Math.cos(o.yaw) * o.v * 0.3, o.len);
    for (const pd of this.peds) { const rx = pd.x - c.x, rz = pd.z - c.z; if (rx * rx + rz * rz < 400) chk(pd.x, pd.z, 0.5); }
    if (c.hitT > 0) { c.hitT -= dt; tv = 0; if (c.hitT > 50) { c.hitT = 0; c.speed = 0; c.x = 1e5; } }
    const dv = tv - c.speed;
    c.speed += clamp(dv, -10 * dt, 3.2 * dt);
    c.speed = Math.max(0, c.speed);
    c.vx = fx * c.speed; c.vz = fz * c.speed;
    c.x += c.vx * dt; c.z += c.vz * dt;
    c.mesh.position.set(c.x, 0, c.z); c.mesh.rotation.y = c.yaw;
  }

  // ---------- pedestrians ----------
  private pickNext(p: Ped) {
    const n = p.b, prev = p.a;
    const opts: PNode[] = [
      { i: n.i, j: n.j, sx: -n.sx, sz: n.sz }, { i: n.i, j: n.j, sx: n.sx, sz: -n.sz },
      { i: n.i + n.sx, j: n.j, sx: -n.sx, sz: n.sz }, { i: n.i, j: n.j + n.sz, sx: n.sx, sz: -n.sz },
    ].filter((o) => nodeOk(o) && !(o.i === prev.i && o.j === prev.j && o.sx === prev.sx && o.sz === prev.sz));
    // can't walk over river by z between 9 and 10
    const valid = opts.filter((o) => !((n.j === RIVER_J && o.j === RIVER_J + 1) || (n.j === RIVER_J + 1 && o.j === RIVER_J)) || (o.j === n.j));
    const pick = valid.length ? valid[(Math.random() * valid.length) | 0] : prev;
    p.a = n; p.b = pick;
    const [ax, az] = npos(p.a), [bx, bz] = npos(p.b);
    p.len = Math.hypot(bx - ax, bz - az) || 1; p.t = 0;
    p.crossing = p.a.i === p.b.i && p.a.j === p.b.j;
  }
  private spawnPed(px: number, pz: number) {
    for (let t = 0; t < 10; t++) {
      const ci = clamp(Math.round((px + HALF + (Math.random() - 0.5) * 520) / PITCH), 0, N_BLK), cj = clamp(Math.round((pz + HALF + (Math.random() - 0.5) * 520) / PITCH), 0, N_BLK);
      const a: PNode = { i: ci, j: cj, sx: Math.random() < 0.5 ? 1 : -1, sz: Math.random() < 0.5 ? 1 : -1 };
      if (!nodeOk(a)) continue;
      const [x, z] = npos(a);
      const d = Math.hypot(x - px, z - pz);
      if (d < 25 || d > 300) continue;
      const p: Ped = { a, b: a, t: 0, len: 1, speed: 1.1 + Math.random() * 0.6, wait: Math.random() * 2, x, z, yaw: 0, ph: Math.random() * 6, col: new THREE.Color().setHSL(Math.random(), 0.5, 0.55), crossing: false };
      this.pickNext(p); this.peds.push(p); return;
    }
  }
  private updatePeds(dt: number, player: Vehicle, others: Vehicle[]) {
    const px = player.pos.x, pz = player.pos.z;
    const inCity = Math.abs(px) < HALF + 100 && Math.abs(pz) < HALF + 100;
    const want = this.enabled && inCity ? this.maxPeds : 0;
    for (let i = this.peds.length - 1; i >= 0; i--) if (Math.hypot(this.peds[i].x - px, this.peds[i].z - pz) > 340 || !this.enabled) this.peds.splice(i, 1);
    if (this.peds.length < want) this.spawnPed(px, pz);
    const vs = [player, ...others];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), ps = new THREE.Vector3();
    this.peds.forEach((p, idx) => {
      const [ax, az] = npos(p.a), [bx, bz] = npos(p.b);
      let go = true;
      if (p.wait > 0) { p.wait -= dt; go = false; }
      else {
        const mx = p.x, mz = p.z;
        // wait if any fast vehicle is close in front of ped path
        const dirx = (bx - ax) / p.len, dirz = (bz - az) / p.len;
        for (const v of vs) {
          const rx = v.pos.x - mx, rz = v.pos.z - mz, d2 = rx * rx + rz * rz;
          if (d2 < 36 * 36 && Math.abs(v.speed) > 2 && (p.crossing ? true : d2 < 8 * 8)) {
            const al = rx * dirx + rz * dirz;
            if (p.crossing ? Math.hypot(rx, rz) < 30 : al > -2) { go = false; break; }
          }
        }
        if (go) for (const c of this.cars) {
          const rx = c.x - mx, rz = c.z - mz;
          if (c.speed > 1.5 && rx * rx + rz * rz < (p.crossing && p.t < 0.1 ? 28 * 28 : 6 * 6)) { go = false; break; }
        }
      }
      if (go) {
        p.t += (p.speed * dt) / p.len;
        if (p.t >= 1) { p.t = 1; p.wait = 0.2 + Math.random() * 1.5; this.pickNext(p); }
      }
      const f = clamp(p.t, 0, 1);
      p.x = ax + (bx - ax) * f; p.z = az + (bz - az) * f;
      const dx = bx - ax, dz = bz - az;
      p.yaw = Math.atan2(dx, dz);
      if (go) p.ph += dt * 9;
      const bob = go ? Math.abs(Math.sin(p.ph)) * 0.05 : 0;
      e.set(0, p.yaw, go ? Math.sin(p.ph) * 0.05 : 0); q.setFromEuler(e);
      ps.set(p.x, 0.12 + bob, p.z);
      m.compose(ps, q, sc);
      this.torso.setMatrixAt(idx, m); this.rest.setMatrixAt(idx, m); this.torso.setColorAt(idx, p.col);
    });
    this.torso.count = this.rest.count = this.peds.length;
    this.torso.instanceMatrix.needsUpdate = true; this.rest.instanceMatrix.needsUpdate = true;
    if (this.torso.instanceColor) this.torso.instanceColor.needsUpdate = true;
  }
}

function mergeSimple(geos: THREE.BufferGeometry[], colors?: number[][]) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  geos.forEach((g, gi) => {
    const q = g.index ? g.toNonIndexed() : g;
    const p = q.attributes.position, n = q.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i));
      const c = colors ? colors[gi] : [1, 1, 1]; col.push(c[0], c[1], c[2]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
