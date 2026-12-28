import { LANE, MOUNT_LEN, clamp, lineC, roadSlope, roadX, roadH } from './terrain';
import { Vehicle } from './vehicle';
import { Traffic } from './traffic';

const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export interface Route { n: number; x: Float32Array; z: Float32Array; speed: Float32Array; yaw: Float32Array; spacing: number; total: number; curve: Float32Array }

function resample(pts: [number, number][], spacing: number): [number, number][] {
  const out: [number, number][] = [pts[0]];
  let acc = 0, cur = pts[0];
  for (let i = 1; i < pts.length; i++) {
    let nxt = pts[i];
    let seg = Math.hypot(nxt[0] - cur[0], nxt[1] - cur[1]);
    while (acc + seg >= spacing) {
      const t = (spacing - acc) / seg;
      cur = [cur[0] + (nxt[0] - cur[0]) * t, cur[1] + (nxt[1] - cur[1]) * t];
      out.push(cur); seg = Math.hypot(nxt[0] - cur[0], nxt[1] - cur[1]); acc = 0;
    }
    acc += seg; cur = nxt;
  }
  out.push(pts[pts.length - 1]);
  return out;
}
function chaikin(p: [number, number][], it: number) {
  let a = p;
  for (let k = 0; k < it; k++) {
    const b: [number, number][] = [a[0]];
    for (let i = 0; i < a.length - 1; i++) {
      const [x0, z0] = a[i], [x1, z1] = a[i + 1];
      b.push([x0 * 0.75 + x1 * 0.25, z0 * 0.75 + z1 * 0.25], [x0 * 0.25 + x1 * 0.75, z0 * 0.25 + z1 * 0.75]);
    }
    b.push(a[a.length - 1]); a = b;
  }
  return a;
}
export function finishRoute(raw: [number, number][], aLat = 11, spacing = 4): Route {
  const pts = resample(raw, spacing);
  const n = pts.length;
  const x = new Float32Array(n), z = new Float32Array(n), yaw = new Float32Array(n), curve = new Float32Array(n), speed = new Float32Array(n);
  for (let i = 0; i < n; i++) { x[i] = pts[i][0]; z[i] = pts[i][1]; }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    yaw[i] = Math.atan2(x[b] - x[a], z[b] - z[a]);
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3);
    curve[i] = Math.abs(wrap(yaw[b] - yaw[a])) / (Math.max(1, b - a) * spacing);
    speed[i] = Math.min(110, Math.sqrt(aLat / Math.max(curve[i], 1e-4)));
  }
  speed[n - 1] = Math.min(speed[n - 1], 40);
  for (let i = n - 2; i >= 0; i--) speed[i] = Math.min(speed[i], Math.sqrt(speed[i + 1] * speed[i + 1] + 2 * 12 * spacing));
  return { n, x, z, speed, yaw, spacing, total: n * spacing, curve };
}

export function gridRoute(nodes: [number, number][], laps = 1, closed = false): Route {
  // expand manhattan
  const seq: [number, number][] = [nodes[0]];
  const all = closed ? [...nodes, nodes[0]] : nodes;
  for (let l = 0; l < laps; l++) {
    for (let k = l === 0 ? 1 : 0; k < all.length; k++) {
      let [ci, cj] = seq[seq.length - 1];
      const [ti, tj] = all[k];
      while (ci !== ti) { ci += Math.sign(ti - ci); seq.push([ci, cj]); }
      while (cj !== tj) { cj += Math.sign(tj - cj); seq.push([ci, cj]); }
    }
  }
  const pts: [number, number][] = [];
  const right = (dx: number, dz: number): [number, number] => [-dz, dx];
  for (let k = 0; k < seq.length; k++) {
    const c = seq[k];
    const cx = lineC(c[0]), cz = lineC(c[1]);
    const prev = seq[k - 1], next = seq[k + 1];
    const d1 = prev ? [Math.sign(c[0] - prev[0]), Math.sign(c[1] - prev[1])] : null;
    const d2 = next ? [Math.sign(next[0] - c[0]), Math.sign(next[1] - c[1])] : null;
    const a = d1 || d2!, b = d2 || d1!;
    const ra = right(a[0], a[1]), rb = right(b[0], b[1]);
    if (a[0] === b[0] && a[1] === b[1]) pts.push([cx + ra[0] * LANE, cz + ra[1] * LANE]);
    else { pts.push([cx + ra[0] * LANE + rb[0] * LANE, cz + ra[1] * LANE + rb[1] * LANE]); }
  }
  // add a lead-in/out
  const s0 = seq[0], s1 = seq[1];
  const d0 = [Math.sign(s1[0] - s0[0]), Math.sign(s1[1] - s0[1])];
  pts.unshift([pts[0][0] - d0[0] * 30, pts[0][1] - d0[1] * 30]);
  const sl = seq[seq.length - 1], sp = seq[seq.length - 2];
  const dl = [Math.sign(sl[0] - sp[0]), Math.sign(sl[1] - sp[1])];
  pts.push([pts[pts.length - 1][0] + dl[0] * 30, pts[pts.length - 1][1] + dl[1] * 30]);
  return finishRoute(chaikin(pts, 3), 11);
}

export function mountainRoute(up: boolean): Route {
  const pts: [number, number][] = [];
  const t0 = up ? 10 : MOUNT_LEN - 40, t1 = up ? MOUNT_LEN - 60 : 10, st = up ? 4 : -4;
  for (let t = t0; up ? t <= t1 : t >= t1; t += st) {
    const z = -(t + 1130), cx = roadX(z), sl = roadSlope(z), l = Math.hypot(1, sl);
    const nx = 1 / l, nz = -sl / l;
    const sd = up ? LANE : -LANE;
    pts.push([cx + nx * sd, z + nz * sd]);
  }
  return finishRoute(pts, 9.5);
}
export function mountainY(z: number) { return roadH(-z - 1130); }

export class AIDriver {
  idx = 0; nitroT = 0; blocked = 0; lateral = 0;
  constructor(public skill: number) {}
  drive(v: Vehicle, r: Route, dt: number, rubber: number, traffic: Traffic | null, others: Vehicle[]) {
    // locate
    let best = 1e9, bi = this.idx;
    const lo = Math.max(0, this.idx - 4), hi = Math.min(r.n - 1, this.idx + 40);
    for (let i = lo; i <= hi; i++) { const d = (r.x[i] - v.pos.x) ** 2 + (r.z[i] - v.pos.z) ** 2; if (d < best) { best = d; bi = i; } }
    this.idx = bi;
    const spd = v.speed;
    const look = Math.min(r.n - 1, bi + Math.ceil((6 + Math.abs(spd) * 0.42) / r.spacing));
    let tx = r.x[look], tz = r.z[look];
    // obstacle ahead
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    let gap = 99, ospd = 0;
    const chk = (ox: number, oz: number, os: number) => {
      const rx = ox - v.pos.x, rz = oz - v.pos.z, al = rx * fx + rz * fz, la = rx * fz - rz * fx;
      if (al > 1 && al < 10 + spd * 1.4 && Math.abs(la) < 2.6 && al < gap) { gap = al; ospd = os; }
    };
    if (traffic) for (const c of traffic.cars) chk(c.x, c.z, c.speed);
    for (const o of others) if (o !== v) chk(o.pos.x, o.pos.z, o.speed);
    this.blocked = gap < 99 ? 1 : Math.max(0, this.blocked - dt * 2);
    const targetLat = gap < 99 ? 3.6 : 0;
    this.lateral += (targetLat - this.lateral) * Math.min(1, dt * 2.5);
    const ry = r.yaw[look];
    tx += Math.sin(ry + Math.PI / 2) * -this.lateral * -1; tz += Math.cos(ry + Math.PI / 2) * -this.lateral * -1;
    const want = Math.atan2(tx - v.pos.x, tz - v.pos.z);
    const err = wrap(want - v.yaw);
    let tv = r.speed[Math.min(r.n - 1, bi + 2)] * (0.72 + 0.2 * this.skill) * rubber;
    tv = Math.min(tv, v.stats.vmax * 0.97);
    if (gap < 99) tv = Math.min(tv, Math.max(ospd * 0.9, (gap - 6) * 1.1));
    const c = v.ctrl;
    c.steer = clamp(-err * 1.7, -1, 1);
    c.throttle = clamp((tv - spd) * 0.5, 0, 1);
    c.brake = spd > tv + 1.5 ? clamp((spd - tv) * 0.3, 0, 1) : 0;
    if (spd < 1.5 && tv < 2 && gap < 99) { c.throttle = 0; }
    c.handbrake = false;
    this.nitroT -= dt;
    const straight = r.curve[Math.min(r.n - 1, bi + 12)] < 0.004 && Math.abs(err) < 0.12;
    c.nitro = straight && v.nitro > (c.nitro ? 8 : 55) && spd < v.stats.vmax * 0.92 && this.skill > 0.6 && gap > 90;
    if (best > 40 * 40) { /* far off route: slow */ c.throttle *= 0.5; }
  }
}
