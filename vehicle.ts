import * as THREE from 'three';
import { Stats } from './config';
import { clamp, groundHeight } from './terrain';
import { World } from './world';

export interface Controls { throttle: number; brake: number; steer: number; handbrake: boolean; nitro: boolean }
const G = 9.8;

export class Vehicle {
  pos = new THREE.Vector3();
  yaw = 0; vx = 0; vz = 0; yawRate = 0; steer = 0;
  speed = 0; slip = 0; gear = 1; rpm = 0.2; rpmT = 0.2; nitro = 100; nitroOn = false; turbo = 0; shiftT = 0;
  pitch = 0; roll = 0; accelL = 0; accelF = 0;
  drift = false; driftTime = 0; wheelspin = 0; braking = false;
  ctrl: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
  surface = 1;
  frozen = false;
  onHit?: (impact: number) => void;
  onShift?: () => void;
  onBov?: () => void;
  distance = 0;
  private lastThr = 0;
  private prevVF = 0;
  private prevVL = 0;
  private hitCool = 0;

  constructor(public stats: Stats) {}

  place(x: number, z: number, yaw: number) {
    this.pos.set(x, groundHeight(x, z), z); this.yaw = yaw; this.vx = this.vz = 0; this.yawRate = 0; this.steer = 0; this.speed = 0;
    this.turbo = 0; this.nitroOn = false; this.drift = false;
  }

  circles(out: number[]) {
    const s = this.stats, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const r = s.wid * 0.5 * 1.02, o = s.len * 0.3;
    out.length = 0;
    for (const k of [-1, 0, 1]) out.push(this.pos.x + fx * o * k, this.pos.z + fz * o * k, r);
    return out;
  }

  update(dt: number, world: World) {
    const st = this.stats;
    if (this.frozen) { this.vx = this.vz = 0; this.speed = 0; this.rpmT = 0.2 + this.ctrl.throttle * 0.5; this.rpm += (this.rpmT - this.rpm) * Math.min(1, dt * 8); this.updateGround(dt); return; }
    const c = this.ctrl;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), lx = Math.cos(this.yaw), lz = -Math.sin(this.yaw);
    let vF = this.vx * fx + this.vz * fz, vL = this.vx * lx + this.vz * lz;
    const thr = c.throttle, brk = c.brake;
    const mu = st.grip * this.surface * G;
    const sa = Math.abs(vF);
    // nitro
    const wantN = c.nitro && this.nitro > 0.5 && vF > 2;
    this.nitroOn = wantN;
    if (wantN) this.nitro = Math.max(0, this.nitro - st.nitroUse * dt);
    else this.nitro = Math.min(100, this.nitro + (this.drift ? 7 : 1.4) * dt);
    // turbo spool
    const spoolT = thr > 0.6 && this.rpm > 0.35 ? 1 : 0;
    this.turbo += (spoolT - this.turbo) * Math.min(1, dt * (spoolT ? 1.2 : 2.5));
    if (this.lastThr > 0.6 && thr < 0.2 && this.turbo > 0.55) this.onBov?.();
    this.lastThr = thr;
    // longitudinal
    let a = 0;
    const vmax = st.vmax * (wantN ? 1.18 : 1);
    const ratio = clamp(vF / vmax, 0, 1.3);
    let drive = 0;
    if (thr > 0 && vF > -1) {
      drive = st.a0 * (1 + this.turbo * st.turbo * 2.2) * (wantN ? st.nitroPower : 1) * Math.max(0, 1 - Math.pow(ratio, 1.8)) * thr;
    } else if (wantN) drive = st.a0 * st.nitroPower * 0.5 * Math.max(0, 1 - Math.pow(ratio, 1.8));
    const trac = mu * 1.05;
    this.wheelspin = clamp((drive - trac * 0.85) / trac, 0, 1) * (vF < 25 ? 1 : 0);
    if (this.shiftT > 0) { this.shiftT -= dt; drive *= 0.35; }
    drive = Math.min(drive, trac);
    a += drive;
    this.braking = false;
    if (brk > 0.05) {
      if (vF > 1) { a -= Math.min(st.brake * 24 * brk, mu * 1.02); this.braking = true; }
      else a -= st.a0 * 0.42 * brk * clamp(1 + vF / 16, 0, 1);
    }
    if (thr > 0.05 && vF < -1) { a += 18 * thr; this.braking = true; }
    if (c.handbrake) a -= Math.sign(vF) * Math.min(sa, 1) * 3.5;
    a -= Math.sign(vF) * (0.22 + 0.0011 * vF * vF) * (this.surface < 0.8 ? 1.25 : 1);
    a -= G * Math.sin(this.pitch) * 0.95;
    a -= Math.sign(vF) * clamp(Math.abs(vL), 0, 12) * 0.4;
    // steering
    const lockMax = 0.62 + (0.11 - 0.62) * clamp(sa / 48, 0, 1);
    const tgt = c.steer;
    this.steer += (tgt - this.steer) * Math.min(1, dt * (Math.abs(tgt) < 0.02 ? 9 : 7.5));
    const delta = this.steer * lockMax;
    let yawT = -(vF / st.wb) * Math.tan(delta);
    const latLim = mu * 0.98 * (c.handbrake ? 0.95 : 1);
    const yawLim = (latLim / Math.max(sa, 6)) * 1.3;
    yawT = clamp(yawT, -yawLim, yawLim);
    if (c.handbrake && sa > 8) yawT *= 1.35;
    // lateral grip
    let latMax = mu;
    if (c.handbrake) latMax *= 0.28;
    else if (drive > trac * 0.9 && sa > 6) latMax *= 0.62 + 0.18 * (st.drift - 0.8);
    else if (Math.abs(vL) > 3.5) latMax *= 0.78 + 0.18 / st.drift;
    if (this.nitroOn) latMax *= 0.9;
    const kG = 8 * this.surface;
    const aLat = clamp(-vL * kG, -latMax, latMax);
    vF += a * dt; vL += aLat * dt;
    if ((vF > 0) !== (this.speed > 0) && thr === 0 && brk === 0 && Math.abs(vF) < 0.4) vF = 0;
    this.vx = fx * vF + lx * vL; this.vz = fz * vF + lz * vL;
    this.yawRate += (yawT - this.yawRate) * Math.min(1, dt * (c.handbrake ? 5 : 10));
    this.yaw += this.yawRate * dt;
    this.accelL = (vL - this.prevVL) / Math.max(dt, 1e-3); this.accelF = (vF - this.prevVF) / Math.max(dt, 1e-3);
    this.prevVL = vL; this.prevVF = vF;
    this.speed = vF; this.slip = vL;
    // drift state
    const drifting = Math.abs(vL) > 3.2 && sa > 9;
    if (drifting) { this.driftTime += dt; this.drift = true; } else { this.driftTime = Math.max(0, this.driftTime - dt * 2); if (this.driftTime <= 0) this.drift = false; }
    // gearbox / rpm
    const frac = clamp(sa / st.vmax, 0, 1.05);
    const gm = [0.15, 0.28, 0.42, 0.58, 0.76, 1.1];
    let g = 0; while (g < 5 && frac > gm[g]) g++;
    if (g + 1 !== this.gear) { if (sa > 3 && this.gear > 0) { this.shiftT = 0.11; this.onShift?.(); } this.gear = g + 1; }
    const lo = g ? gm[g - 1] * 0.62 : 0;
    let r = 0.2 + 0.8 * clamp((frac - lo) / (gm[g] - lo), 0, 1);
    if (sa < 2) r = 0.18 + thr * 0.62;
    if (this.wheelspin > 0) r = Math.max(r, 0.75);
    this.rpmT = r;
    this.rpm += (r - this.rpm) * Math.min(1, dt * (thr > 0 ? 9 : 5));
    // position
    this.pos.x += this.vx * dt; this.pos.z += this.vz * dt;
    this.distance += Math.abs(vF) * dt;
    this.hitCool -= dt;
    this.collide(world);
    this.updateGround(dt);
  }

  private updateGround(dt: number) {
    const st = this.stats, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), lx = Math.cos(this.yaw), lz = -Math.sin(this.yaw);
    const hw = st.wb / 2, tw = st.wid * 0.4;
    const px = this.pos.x, pz = this.pos.z;
    const hF = groundHeight(px + fx * hw, pz + fz * hw), hR = groundHeight(px - fx * hw, pz - fz * hw);
    const hL = groundHeight(px + lx * tw, pz + lz * tw), hRr = groundHeight(px - lx * tw, pz - lz * tw);
    const y = (hF + hR) / 2;
    this.pos.y += (y - this.pos.y) * Math.min(1, dt * 14);
    this.pitch += (Math.atan2(hF - hR, st.wb) - this.pitch) * Math.min(1, dt * 8);
    this.roll += (Math.atan2(hL - hRr, tw * 2) - this.roll) * Math.min(1, dt * 8);
  }

  private tmp: number[] = [];
  private collide(world: World) {
    const cs = this.circles(this.tmp);
    for (let k = 0; k < 3; k++) {
      const cx = cs[k * 3], cz = cs[k * 3 + 1], r = cs[k * 3 + 2];
      for (const b of world.query(cx, cz)) {
        if (cx + r < b.minX || cx - r > b.maxX || cz + r < b.minZ || cz - r > b.maxZ) continue;
        const px = clamp(cx, b.minX, b.maxX), pz = clamp(cz, b.minZ, b.maxZ);
        let nx = cx - px, nz = cz - pz, d = Math.hypot(nx, nz), pen: number;
        if (d > 1e-4) { nx /= d; nz /= d; pen = r - d; if (pen <= 0) continue; } else {
          const dl = cx - b.minX, dr = b.maxX - cx, dt2 = cz - b.minZ, db = b.maxZ - cz, m = Math.min(dl, dr, dt2, db);
          if (m === dl) { nx = -1; nz = 0; } else if (m === dr) { nx = 1; nz = 0; } else if (m === dt2) { nx = 0; nz = -1; } else { nx = 0; nz = 1; }
          pen = r + m;
        }
        this.bounce(nx, nz, pen, cx - this.pos.x, cz - this.pos.z);
        cs[0] += 0; // keep circles approx valid
      }
    }
    const rp = world.railPush(this.pos.x, this.pos.z);
    if (rp) this.bounce(rp.nx, rp.nz, rp.pen, 0, 0);
    // world bounds
    if (this.pos.x > 2300) this.bounce(-1, 0, this.pos.x - 2300, 0, 0); else if (this.pos.x < -2300) this.bounce(1, 0, -2300 - this.pos.x, 0, 0);
    if (this.pos.z > 1900) this.bounce(0, -1, this.pos.z - 1900, 0, 0); else if (this.pos.z < -3590) this.bounce(0, 1, -3590 - this.pos.z, 0, 0);
  }

  bounce(nx: number, nz: number, pen: number, rx: number, rz: number, soft = 1) {
    this.pos.x += nx * pen * soft; this.pos.z += nz * pen * soft;
    const vn = this.vx * nx + this.vz * nz;
    if (vn < 0) {
      this.vx -= (1 + 0.28) * vn * nx; this.vz -= (1 + 0.28) * vn * nz;
      this.vx *= 0.985; this.vz *= 0.985;
      this.yawRate += (rz * nx - rx * nz) * -vn * 0.03;
      this.yawRate = clamp(this.yawRate, -3, 3);
      if (-vn > 2.5 && this.hitCool <= 0) { this.hitCool = 0.25; this.onHit?.(-vn); }
    }
  }
}

// car-vs-car resolution (a dynamic, b dynamic or kinematic)
export function collideCars(a: Vehicle, b: { circles: (o: number[]) => number[]; vx: number; vz: number; pos: { x: number; z: number }; dyn?: Vehicle; kin?: { bump: (nx: number, nz: number, impact: number) => void } }) {
  const ca = a.circles([]), cb = b.circles([]);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const dx = ca[i * 3] - cb[j * 3], dz = ca[i * 3 + 1] - cb[j * 3 + 1], rr = ca[i * 3 + 2] + cb[j * 3 + 2];
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) continue;
    const d = Math.sqrt(d2) || 0.001, nx = dx / d, nz = dz / d, pen = rr - d;
    const rvx = a.vx - b.vx, rvz = a.vz - b.vz, vn = rvx * nx + rvz * nz;
    if (b.dyn) {
      const o = b.dyn, ma = a.stats.mass, mb = o.stats.mass, tot = ma + mb;
      a.pos.x += nx * pen * (mb / tot); a.pos.z += nz * pen * (mb / tot);
      o.pos.x -= nx * pen * (ma / tot); o.pos.z -= nz * pen * (ma / tot);
      if (vn < 0) {
        const j = (-(1.25) * vn) / (1 / ma + 1 / mb);
        a.vx += (j / ma) * nx; a.vz += (j / ma) * nz; o.vx -= (j / mb) * nx; o.vz -= (j / mb) * nz;
        if (-vn > 2.5) { a.onHit?.(-vn); }
      }
    } else {
      a.pos.x += nx * pen; a.pos.z += nz * pen;
      if (vn < 0) {
        a.vx -= 1.2 * vn * nx; a.vz -= 1.2 * vn * nz; a.vx *= 0.96; a.vz *= 0.96;
        a.yawRate += ((cb[j * 3 + 1] - a.pos.z) * nx - (cb[j * 3] - a.pos.x) * nz) * -vn * 0.02;
        if (-vn > 2) a.onHit?.(-vn);
        b.kin?.bump(-nx, -nz, -vn);
      }
    }
  }
}
