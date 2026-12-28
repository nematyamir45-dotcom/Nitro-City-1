import * as THREE from 'three';
import {
  CARS, CarConfig, SaveData, Weather, WEATHERS, carById, computeStats, defaultConfig, fa, loadSave, writeSave,
} from './config';
import { CarModel, buildCar } from './carModel';
import { World, QUALITY } from './world';
import { Environment } from './environment';
import { Vehicle, collideCars } from './vehicle';
import { Traffic } from './traffic';
import { GameAudio } from './audio';
import { input, initInput, readControls } from './input';
import { AIDriver, Route } from './ai';
import { MISSIONS, MissionDef, missionById } from './missions';
import { HALF, MOUNT_LEN, MZ0, PITCH, RIVER_Z0, RIVER_Z1, clamp, groundHeight, lerp, lineC, projectRoad, roadH, roadX, roadSlope } from './terrain';
import { nightUniform } from './carModel';
import { beamTexture, smokeTexture } from './textures';

const wrap = (a: number) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export interface MissionHud { name: string; icon: string; lines: string[]; timer: string; state: string; countdown: string; color: string }
export interface HudState {
  speed: number; rpm: number; gear: number; nitro: number; turbo: number; money: number; clock: string; weather: string; weatherIcon: string; cam: number;
  mission: MissionHud | null; driftScore: number; driftMult: number; arrow: number | null; arrowDist: number; hint: string; fps: number;
  nitroOn: boolean; boost: number; paused: boolean; gearStr: string;
}
export interface ResultInfo { title: string; success: boolean; lines: string[]; reward: number; position?: number }
export type GameEvent =
  | { type: 'mode'; mode: 'title' | 'play' | 'garage' }
  | { type: 'result'; result: ResultInfo }
  | { type: 'toast'; text: string; kind?: string }
  | { type: 'loading'; text: string; pct: number }
  | { type: 'ready' }
  | { type: 'money' };

interface Racer { v: Vehicle; model: CarModel; ai: AIDriver; name: string; finished: boolean; time: number; rig: THREE.Group }
interface Run {
  def: MissionDef; state: 'countdown' | 'running' | 'finished'; t: number; cd: number; route?: Route;
  cps: { x: number; z: number; idx: number; bonus?: number; kmh?: number }[]; cpIdx: number; timeLeft: number;
  driftTotal: number; hits: number; resultDelay: number; playerFinished: boolean; finishRank: number; msg: string; lastCpIdx: number; finishedCount: number;
}

export class Game {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 1, 0.5, 6000);
  env!: Environment; world!: World; traffic!: Traffic; audio = new GameAudio();
  save: SaveData = loadSave();
  mode: 'title' | 'play' | 'garage' = 'title';
  paused = false;
  player!: Vehicle; model!: CarModel; rig = new THREE.Group();
  spots: THREE.SpotLight[] = [];
  racers: Racer[] = [];
  run: Run | null = null;
  routes: Record<string, Route> = {};
  markers: { id: string; x: number; z: number; color: string; group: THREE.Group; kind: 'mission' | 'garage' }[] = [];
  cpMarks: THREE.Group[] = [];
  skid!: { mesh: THREE.Mesh; pos: Float32Array; head: number; last: (THREE.Vector3 | null)[] };
  smoke!: { pts: THREE.Points; n: number; pos: Float32Array; size: Float32Array; alpha: Float32Array; col: Float32Array; vel: Float32Array; life: Float32Array; max: Float32Array; s0: Float32Array; s1: Float32Array; head: number; mat: THREE.ShaderMaterial };
  cam = { yaw: 0, mode: 0, fov: 62, shake: 0, lookY: 0 };
  hud: HudState = { speed: 0, rpm: 0, gear: 1, nitro: 100, turbo: 0, money: 0, clock: '', weather: '', weatherIcon: '', cam: 0, mission: null, driftScore: 0, driftMult: 1, arrow: null, arrowDist: 0, hint: '', fps: 60, nitroOn: false, boost: 0, paused: false, gearStr: 'N' };
  garage = { scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(40, 1, 0.1, 100), group: new THREE.Group(), model: null as CarModel | null, yaw: 0.6, pitch: 0.18, dist: 7.2, drag: false, auto: true };
  private clockT = new THREE.Clock();
  private fpsAcc = 0; private fpsN = 0; private dynRes = 1; private lowT = 0;
  private cooldown = 0;
  private weatherT = 90;
  private driftScore = 0; private driftMult = 1; private driftBank = 0;
  private titleT = 0;
  private lampOn = 0;
  private flameT = 0;
  private fps = 60;
  private ready = false;
  private disposed = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch = 0;
  private toastId = 0;
  q = QUALITY[this.save.settings.quality];

  constructor(public canvas: HTMLCanvasElement, public emit: (e: GameEvent) => void) {}

  async init() {
    const step = async (text: string, pct: number) => { this.emit({ type: 'loading', text, pct }); await new Promise((r) => setTimeout(r, 30)); };
    await step('آماده‌سازی موتور گرافیکی…', 5);
    const s = this.save.settings; this.q = QUALITY[s.quality];
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: s.quality !== 'low', powerPreference: 'high-performance' });
    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.08;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    // Higher-quality physically based rendering while retaining the existing
    // quality presets and mobile dynamic-resolution system.
    r.useLegacyLights = false;
    r.info.autoReset = true;
    this.applyQuality();
    this.scene.add(this.camera);
    await step('ساخت آسمان و آب‌وهوا…', 15);
    this.env = new Environment(r, this.scene, s.quality);
    this.env.onThunder = (d) => this.audio.thunder(d);
    this.env.refreshEnv();
    await step('ساخت شهر، جاده‌ها و کوهستان…', 30);
    this.world = new World(this.scene, this.q);
    await step('ترافیک و عابران…', 70);
    this.traffic = new Traffic(this.scene, this.world, this.q.traffic, 60, this.q.shadows);
    this.traffic.maxPeds = this.q.peds; this.traffic.enabled = s.traffic;
    this.player = new Vehicle(computeStats(CARS[0], defaultConfig(CARS[0])));
    this.scene.add(this.rig);
    this.setupLights();
    await step('بارگذاری خودرو…', 80);
    this.setPlayerCar(this.save.selected);
    this.buildEffects();
    this.buildMarkers();
    this.buildGarage();
    for (const m of MISSIONS) if (m.route) this.routes[m.id] = m.route();
    this.relocateMarkers();
    this.spawnPlayer();
    initInput();
    input.onAction = (a) => this.action(a);
    input.steerSens = s.steerSens; input.tiltOn = s.tilt;
    this.cam.mode = s.camera;
    this.env.setHour(15.5); this.env.setWeather('clear');
    this.audio.enabled = s.sound;
    window.addEventListener('resize', this.onResize); this.onResize();
    this.setupPointers();
    this.player.onHit = (imp) => this.onPlayerHit(imp);
    this.player.onShift = () => this.audio.shift();
    this.player.onBov = () => this.audio.bov();
    await step('تقریباً آماده‌ایم…', 95);
    this.ready = true;
    this.renderer.setAnimationLoop(() => this.frame());
    this.emit({ type: 'ready' });
  }

  dispose() { this.disposed = true; this.renderer?.setAnimationLoop(null); window.removeEventListener('resize', this.onResize); }

  // ---------- setup ----------
  applyQuality() {
    const q = this.q;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixel) * this.dynRes);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = q.shadows;
    if (this.env) {
      this.env.sun.castShadow = q.shadows;
      if (this.env.sun.shadow.mapSize.x !== q.shadowSize) { this.env.sun.shadow.mapSize.set(q.shadowSize, q.shadowSize); this.env.sun.shadow.map?.dispose(); this.env.sun.shadow.map = null; }
    }
    this.onResize();
  }
  setQuality(k: 'low' | 'medium' | 'high') {
    this.save.settings.quality = k; this.q = { ...QUALITY[k] }; this.dynRes = 1; this.applyQuality();
    if (this.traffic) { this.traffic.maxCars = this.q.traffic; this.traffic.maxPeds = this.q.peds; }
    this.persist();
  }
  onResize = () => {
    if (!this.renderer) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.garage.cam.aspect = w / h; this.garage.cam.fov = w / h < 1 ? 55 : 40; this.garage.cam.updateProjectionMatrix();
    if (this.smoke) this.smoke.mat.uniforms.uScale.value = this.renderer.domElement.height / 900;
  };
  private setupLights() {
    for (const sx of [-1, 1]) {
      const sp = new THREE.SpotLight(0xfff2d8, 0, 85, 0.5, 0.6, 1.4);
      sp.position.set(sx * 0.6, 0.7, 2); sp.target.position.set(sx * 0.6, 0.2, 30);
      this.rig.add(sp, sp.target); this.spots.push(sp);
    }
  }
  setPlayerCar(id: string) {
    const spec = carById(id);
    if (!this.save.owned[id]) this.save.owned[id] = defaultConfig(spec);
    this.save.selected = id;
    const cfg = this.save.owned[id];
    if (this.model) { this.rig.remove(this.model.root); this.model.dispose(); }
    this.model = buildCar(spec, cfg);
    this.model.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    this.rig.add(this.model.root);
    this.player.stats = computeStats(spec, cfg);
    this.audio.setCyl(this.player.stats.cyl);
    this.spots[0].position.set(-0.6, spec.noseY, spec.L / 2 - 0.2); this.spots[1].position.set(0.6, spec.noseY, spec.L / 2 - 0.2);
    this.spots.forEach((sp, i) => sp.target.position.set((i ? 0.6 : -0.6), 0.1, 30));
    this.persist();
  }
  persist() { writeSave(this.save); }
  spawnPlayer() { this.player.place(5, -90, Math.PI); this.player.nitro = 100; this.syncRig(); }

  private buildEffects() {
    const MAX = 1400;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX * 12); const idx: number[] = [];
    for (let i = 0; i < MAX; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
    const m = new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 3; this.scene.add(mesh);
    this.skid = { mesh, pos, head: 0, last: [null, null, null, null] };
    const N = 260;
    const sg = new THREE.BufferGeometry();
    const sp = new Float32Array(N * 3), ss = new Float32Array(N), sa = new Float32Array(N), sc = new Float32Array(N * 3);
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aSize', new THREE.BufferAttribute(ss, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aAlpha', new THREE.BufferAttribute(sa, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('aColor', new THREE.BufferAttribute(sc, 3).setUsage(THREE.DynamicDrawUsage));
    const smat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uMap: { value: smokeTexture() }, uScale: { value: 1 } },
      vertexShader: 'attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale; varying float vA; varying vec3 vC; void main(){ vA=aAlpha; vC=aColor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=aSize*(500.0/-mv.z)*uScale; }',
      fragmentShader: 'uniform sampler2D uMap; varying float vA; varying vec3 vC; void main(){ vec4 t=texture2D(uMap,gl_PointCoord); gl_FragColor=vec4(vC,t.a*vA); }',
    });
    const pts = new THREE.Points(sg, smat); pts.frustumCulled = false; pts.renderOrder = 4; this.scene.add(pts);
    this.smoke = { pts, n: N, pos: sp, size: ss, alpha: sa, col: sc, vel: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N).fill(1), s0: new Float32Array(N), s1: new Float32Array(N), head: 0, mat: smat };
  }
  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, r: number, g: number, b: number) {
    const s = this.smoke, i = s.head; s.head = (s.head + 1) % s.n;
    s.pos[i * 3] = x; s.pos[i * 3 + 1] = y; s.pos[i * 3 + 2] = z; s.vel[i * 3] = vx; s.vel[i * 3 + 1] = vy; s.vel[i * 3 + 2] = vz;
    s.life[i] = life; s.max[i] = life; s.s0[i] = s0; s.s1[i] = s1; s.col[i * 3] = r; s.col[i * 3 + 1] = g; s.col[i * 3 + 2] = b;
  }
  private updateSmoke(dt: number) {
    const s = this.smoke;
    for (let i = 0; i < s.n; i++) {
      if (s.life[i] <= 0) { s.alpha[i] = 0; continue; }
      s.life[i] -= dt; const k = 1 - s.life[i] / s.max[i];
      s.pos[i * 3] += s.vel[i * 3] * dt; s.pos[i * 3 + 1] += s.vel[i * 3 + 1] * dt; s.pos[i * 3 + 2] += s.vel[i * 3 + 2] * dt;
      s.vel[i * 3] *= 0.97; s.vel[i * 3 + 2] *= 0.97;
      s.size[i] = lerp(s.s0[i], s.s1[i], k); s.alpha[i] = (1 - k) * 0.55 * Math.min(1, k * 8);
    }
    const g = s.pts.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aSize.needsUpdate = true; g.attributes.aAlpha.needsUpdate = true; g.attributes.aColor.needsUpdate = true;
  }
  private skidMark(w: number, x: number, y: number, z: number, yaw: number, on: boolean) {
    const k = this.skid, last = k.last[w];
    if (!on) { k.last[w] = null; return; }
    const cur = new THREE.Vector3(x, y, z);
    if (last) {
      const dx = cur.x - last.x, dz = cur.z - last.z, d = Math.hypot(dx, dz);
      if (d < 0.25) return;
      if (d > 4) { k.last[w] = cur; return; }
      const nx = -dz / d * 0.13, nz = dx / d * 0.13;
      const o = k.head * 12; k.head = (k.head + 1) % (k.pos.length / 12);
      const p = k.pos;
      p[o] = last.x + nx; p[o + 1] = last.y; p[o + 2] = last.z + nz; p[o + 3] = last.x - nx; p[o + 4] = last.y; p[o + 5] = last.z - nz;
      p[o + 6] = cur.x - nx; p[o + 7] = y; p[o + 8] = cur.z - nz; p[o + 9] = cur.x + nx; p[o + 10] = y; p[o + 11] = cur.z + nz;
      k.mesh.geometry.attributes.position.needsUpdate = true;
    }
    void yaw;
    k.last[w] = cur;
  }

  private mkMarker(color: string, h = 50) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(5, 0.35, 8, 36), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.5; g.add(ring);
    const bm = new THREE.MeshBasicMaterial({ color, map: beamTexture(), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 4.6, h, 20, 1, true), bm);
    beam.position.y = h / 2; beam.scale.y = -1; g.add(beam);
    return g;
  }
  private buildMarkers() {
    for (const m of MISSIONS) {
      const g = this.mkMarker(m.color); this.scene.add(g);
      this.markers.push({ id: m.id, x: m.start.x, z: m.start.z, color: m.color, group: g, kind: 'mission' });
    }
    const gg = this.mkMarker('#22d3ee', 40); this.scene.add(gg);
    this.markers.push({ id: 'garage', x: -5, z: -45, color: '#22d3ee', group: gg, kind: 'garage' });
    for (let i = 0; i < 2; i++) { const c = this.mkMarker(i ? '#ffffff' : '#ffe14d', 70); c.visible = false; this.scene.add(c); this.cpMarks.push(c); }
  }
  private relocateMarkers() {
    for (const mk of this.markers) {
      if (mk.kind !== 'mission') continue;
      const r = this.routes[mk.id];
      if (r) { mk.x = r.x[14]; mk.z = r.z[14]; }
      mk.group.position.set(mk.x, groundHeight(mk.x, mk.z) + 0.1, mk.z);
    }
    const g = this.markers.find((m) => m.kind === 'garage')!; g.group.position.set(g.x, 0.1, g.z);
  }

  // ---------- garage ----------
  private buildGarage() {
    const G = this.garage, sc = G.scene;
    sc.background = new THREE.Color(0x07080c);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.22, metalness: 0.75 }));
    floor.rotation.x = -Math.PI / 2; sc.add(floor);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 12, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0x10131a, roughness: 0.9, side: THREE.BackSide }));
    wall.position.y = 6; sc.add(wall);
    for (const [r, y, c] of [[14.6, 7.5, 0x22d3ee], [14.6, 1.2, 0xff2bd6]] as [number, number, number][]) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.08, 6, 80), new THREE.MeshBasicMaterial({ color: c })); t.rotation.x = Math.PI / 2; t.position.y = y; sc.add(t);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.6, 3.75, 64), new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; sc.add(ring);
    const key = new THREE.SpotLight(0xffffff, 900, 40, 0.7, 0.7, 1.5); key.position.set(4, 11, 6); key.target.position.set(0, 0.5, 0); sc.add(key, key.target);
    const rim1 = new THREE.PointLight(0x22d3ee, 120, 25, 1.6); rim1.position.set(-7, 3, -6); sc.add(rim1);
    const rim2 = new THREE.PointLight(0xff2bd6, 120, 25, 1.6); rim2.position.set(7, 2.5, -5); sc.add(rim2);
    sc.add(new THREE.HemisphereLight(0x8899bb, 0x111118, 0.5));
    sc.add(G.group);
    sc.environmentIntensity = 0.9;
  }
  previewCar(id: string, cfg: CarConfig) {
    const G = this.garage;
    if (G.model) { G.group.remove(G.model.root); G.model.dispose(); }
    const m = buildCar(carById(id), cfg);
    m.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false; });
    G.model = m; G.group.add(m.root);
    m.headMats.forEach((h) => { h.emissiveIntensity = 2.2; });
    m.tailMat.emissiveIntensity = 1.6;
    m.wheels.forEach((w) => { w.rotation.x = 0; });
  }
  openGarage() {
    if (this.mode === 'garage') return;
    this.mode = 'garage'; this.paused = false; this.player.ctrl = { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false };
    this.audio.horn(false);
    this.previewCar(this.save.selected, this.save.owned[this.save.selected]);
    this.garage.yaw = 0.6; this.garage.dist = 7.2;
    this.emit({ type: 'mode', mode: 'garage' });
  }
  closeGarage(saveSel?: { id: string }) {
    const G = this.garage;
    if (G.model) { G.group.remove(G.model.root); G.model.dispose(); G.model = null; }
    if (saveSel) this.setPlayerCar(saveSel.id); else this.setPlayerCar(this.save.selected);
    this.mode = 'play'; this.paused = false;
    this.emit({ type: 'mode', mode: 'play' });
    this.cooldown = 4;
  }
  purchase(cost: number) {
    if (this.save.money < cost) { this.toast('پول کافی نیست!', 'bad'); return false; }
    this.save.money -= cost; this.audio.cash(); this.persist(); this.emit({ type: 'money' }); return true;
  }

  // ---------- pointer (garage orbit) ----------
  private setupPointers() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => { if (this.mode !== 'garage') return; this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.garage.auto = false; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => {
      if (this.mode !== 'garage') return;
      const p = this.pointers.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch) this.garage.dist = clamp(this.garage.dist - (d - this.pinch) * 0.02, 3.5, 12); this.pinch = d;
      } else { this.garage.yaw -= dx * 0.008; this.garage.pitch = clamp(this.garage.pitch + dy * 0.005, 0.02, 0.9); }
    });
    const up = (e: PointerEvent) => { this.pointers.delete(e.pointerId); this.pinch = 0; if (!this.pointers.size) setTimeout(() => { if (!this.pointers.size) this.garage.auto = true; }, 2500); };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => { if (this.mode === 'garage') this.garage.dist = clamp(this.garage.dist + e.deltaY * 0.005, 3.5, 12); }, { passive: true });
  }

  // ---------- actions ----------
  action(a: string) {
    if (a === 'camera') this.cycleCam();
    else if (a === 'reset') this.resetCar();
    else if (a === 'pause') { if (this.mode === 'play') this.setPaused(!this.paused); }
    else if (a === 'garage') { if (this.mode === 'play') this.openGarage(); }
  }
  setPaused(p: boolean) { this.paused = p; this.hud.paused = p; if (p) this.audio.horn(false); this.emit({ type: 'mode', mode: this.mode }); }
  cycleCam() { this.cam.mode = (this.cam.mode + 1) % 3; this.save.settings.camera = this.cam.mode; this.toast(['دوربین: پشت ماشین', 'دوربین: داخل ماشین', 'دوربین: کاپوت'][this.cam.mode]); }
  toast(text: string, kind = 'info') { this.toastId++; this.emit({ type: 'toast', text, kind }); }
  startGame() {
    this.audio.init(); this.cam.yaw = this.player.yaw; this.mode = 'play'; this.paused = false; this.emit({ type: 'mode', mode: 'play' });
    this.audio.setEnabled(this.save.settings.sound);
    this.cooldown = 3;
  }
  toTitle() { this.abortMission(); this.mode = 'title'; this.paused = false; this.emit({ type: 'mode', mode: 'title' }); }
  setWeather(w: Weather) { this.env.setWeather(w); this.toast('آب‌وهوا: ' + (WEATHERS.find((x) => x.id === w)?.name || '')); }
  setHour(h: number) { this.env.setHour(h); this.env.refreshEnv(); }

  resetCar() {
    const p = this.player;
    if (this.run && this.run.route && this.run.cpIdx > 0) {
      const r = this.run.route, i = Math.min(r.n - 1, this.run.lastCpIdx);
      p.place(r.x[i], r.z[i], r.yaw[i]);
    } else if (p.pos.z < MZ0 - 30) {
      const pr = projectRoad(p.pos.x, p.pos.z), z = pr.zs, cx = roadX(z), sl = roadSlope(z), l = Math.hypot(1, sl);
      const up = Math.cos(p.yaw) < 0; const sd = up ? 5 : -5;
      p.place(cx + sd / l, z - (sl * sd) / l, up ? Math.PI + Math.atan(sl) * 0 : 0);
    } else if (Math.abs(p.pos.x) < HALF && Math.abs(p.pos.z) < HALF) {
      const rx = (p.pos.x + HALF) / PITCH, rz = (p.pos.z + HALF) / PITCH;
      const dx = Math.abs(rx - Math.round(rx)), dz = Math.abs(rz - Math.round(rz));
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      if (dx < dz) { const x = lineC(clamp(Math.round(rx), 0, 16)); const dir = fz >= 0 ? 1 : -1; p.place(x - dir * 5, clamp(p.pos.z, -HALF + 20, HALF - 20), dir > 0 ? 0 : Math.PI); }
      else { const z = lineC(clamp(Math.round(rz), 0, 16)); const dir = fx >= 0 ? 1 : -1; p.place(clamp(p.pos.x, -HALF + 20, HALF - 20), z + dir * 5, dir > 0 ? Math.PI / 2 : -Math.PI / 2); }
    } else this.spawnPlayer();
    this.cam.yaw = p.yaw;
    this.toast('ماشین روی جاده برگشت');
  }

  // ---------- missions ----------
  startMission(id: string) {
    const def = missionById(id);
    this.abortMission(true);
    this.setPaused(false);
    if (this.mode !== 'play') { this.mode = 'play'; this.emit({ type: 'mode', mode: 'play' }); }
    const run: Run = { def, state: 'countdown', t: 0, cd: 4, cps: [], cpIdx: 0, timeLeft: def.time || 0, driftTotal: 0, hits: 0, resultDelay: 0, playerFinished: false, finishRank: 0, msg: '', lastCpIdx: 0, finishedCount: 0 };
    const p = this.player;
    if (def.type === 'race') {
      const r = this.routes[id]; run.route = r;
      const rowAt = (row: number, lat: number) => {
        const i = Math.max(1, 14 - row * 2), y = r.yaw[i];
        return { x: r.x[i] + Math.cos(y) * lat - Math.sin(y) * 0, z: r.z[i] - Math.sin(y) * lat, yaw: y };
      };
      const slot0 = rowAt(0, -2.2); p.place(slot0.x, slot0.z, slot0.yaw);
      const names = ['سینا', 'آرش', 'مهسا', 'کیان', 'نیما', 'رها'];
      const slots = [rowAt(0, 2.2), rowAt(1, -2.2), rowAt(1, 2.2), rowAt(2, -2.2), rowAt(2, 2.2)];
      for (let k = 0; k < def.ai; k++) {
        const spec = carById((def.aiCars || ['aria'])[k % (def.aiCars?.length || 1)]);
        const cfg = defaultConfig(spec); cfg.paint = ['#ff3b30', '#0a84ff', '#ffd60a', '#30d158', '#bf5af2', '#ff9f0a'][k % 6]; cfg.spoiler = spec.defaultSpoiler;
        const v = new Vehicle(computeStats(spec, cfg)); const model = buildCar(spec, cfg);
        const rig = new THREE.Group(); rig.rotation.order = 'YXZ'; rig.add(model.root); this.scene.add(rig);
        v.place(slots[k].x, slots[k].z, slots[k].yaw); v.frozen = true; v.surface = 1;
        const ai = new AIDriver(def.skill + (Math.random() - 0.5) * 0.06); ai.idx = Math.max(1, 14 - (k < 1 ? 0 : k < 3 ? 2 : 4) * 1);
        this.racers.push({ v, model, ai, name: names[k % names.length], finished: false, time: 0, rig });
        v.onHit = () => { /* silent */ };
      }
      const laps = def.laps || 1; void laps;
      const step = 60;
      for (let i = step; i < r.n - 4; i += step) run.cps.push({ x: r.x[i], z: r.z[i], idx: i });
      run.cps.push({ x: r.x[r.n - 3], z: r.z[r.n - 3], idx: r.n - 3 });
    } else {
      p.place(def.start.x, def.start.z, def.start.yaw);
      if (def.type === 'timeattack' || def.type === 'delivery') for (const c of def.cps!) run.cps.push({ x: c.x, z: c.z, idx: 0, bonus: c.bonus });
      if (def.type === 'speed') for (const g of def.gates!) run.cps.push({ x: g.x, z: g.z, idx: 0, kmh: g.kmh });
    }
    p.frozen = true; p.nitro = 100;
    this.cam.yaw = p.yaw;
    this.run = run; this.driftScore = 0;
    this.traffic.clear();
    this.cooldown = 6;
    this.toast(`${def.icon} ${def.name}`);
    this.audio.init();
  }
  abortMission(silent = false) {
    for (const r of this.racers) { this.scene.remove(r.rig); r.model.dispose(); }
    this.racers = [];
    this.player.frozen = false;
    if (this.run && !silent) this.toast('مأموریت لغو شد');
    this.run = null;
    this.cpMarks.forEach((c) => (c.visible = false));
  }
  private finishRun(success: boolean, extra: string[] = [], position?: number) {
    const run = this.run!; if (run.state === 'finished') return;
    run.state = 'finished';
    const d = run.def;
    let reward = 0;
    const lines = [...extra];
    if (d.type === 'race') {
      const table = [1, 0.55, 0.32, 0.18, 0.1, 0.06];
      reward = Math.round((d.reward * table[Math.min(5, (position || 6) - 1)]) / 100) * 100;
      lines.unshift(`رتبه‌ی شما: ${fa(position || 0)} از ${fa(d.ai + 1)}`);
      lines.push(`زمان: ${this.fmt(run.t)}`);
      success = (position || 9) <= 3;
    } else if (success) {
      reward = d.reward;
      if (d.type === 'delivery') { reward = Math.max(d.reward * 0.5, d.reward - run.hits * 700); lines.push(`برخوردها: ${fa(run.hits)}`); }
      if (d.type === 'drift') reward += Math.floor(this.driftScore * 0.2);
      if (d.type === 'timeattack' || d.type === 'delivery') reward += Math.floor(Math.max(0, run.timeLeft) * 80);
    }
    reward = Math.round(reward / 100) * 100;
    this.save.money += reward;
    if (success || d.type === 'race') {
      const prev = this.save.done[d.id];
      const val = d.type === 'race' ? position || 6 : 1;
      if (success && (prev === undefined || val < prev)) this.save.done[d.id] = val;
    }
    this.persist(); this.emit({ type: 'money' });
    this.emit({ type: 'result', result: { title: success ? 'پیروزی! 🎉' : d.type === 'race' ? 'پایان مسابقه' : 'شکست 😕', success, lines, reward, position } });
    if (success) this.audio.cash();
    this.player.frozen = false;
    for (const r of this.racers) { r.v.frozen = false; }
    this.cpMarks.forEach((c) => (c.visible = false));
    this.cooldown = 8;
    run.resultDelay = 1;
  }
  endResult() {
    // called when user dismisses the result
    for (const r of this.racers) { this.scene.remove(r.rig); r.model.dispose(); }
    this.racers = []; this.run = null;
  }
  private fmt(t: number) { const m = Math.floor(t / 60), s = Math.floor(t % 60), ms = Math.floor((t * 10) % 10); return `${fa(m)}:${fa(String(s).padStart(2, '0'))}.${fa(ms)}`; }

  private onPlayerHit(imp: number) {
    this.audio.crash(imp);
    this.cam.shake = Math.min(1, imp / 14);
    if (this.save.settings.haptics && navigator.vibrate) try { navigator.vibrate(Math.min(200, imp * 12)); } catch { /* ignore */ }
    if (this.run) this.run.hits++;
    if (imp > 5) { this.driftScore = 0; }
    const p = this.player;
    for (let i = 0; i < Math.min(14, imp * 1.5); i++) this.puff(p.pos.x, p.pos.y + 0.6, p.pos.z, (Math.random() - 0.5) * 10, Math.random() * 4, (Math.random() - 0.5) * 10, 0.5, 0.4, 0.15, 1, 0.7, 0.2);
  }

  // ---------- main frame ----------
  private frame() {
    if (this.disposed || !this.ready) return;
    const dt = Math.min(this.clockT.getDelta(), 0.05);
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 1) {
      this.fps = this.fpsN / this.fpsAcc; this.hud.fps = Math.round(this.fps); this.fpsAcc = 0; this.fpsN = 0;
      if (this.fps < 26 && this.dynRes > 0.7) { this.lowT++; if (this.lowT >= 3) { this.dynRes = Math.max(0.7, this.dynRes - 0.12); this.lowT = 0; this.applyQuality(); } } else this.lowT = 0;
    }
    if (this.mode === 'garage') { this.updateGarage(dt); this.renderer.render(this.garage.scene, this.garage.cam); return; }
    if (this.mode === 'title') this.updateTitle(dt);
    else if (!this.paused) this.step(dt);
    else this.audio.update({ rpm: 0.15, throttle: 0, speed: 0, slip: 0, nitro: false, turbo: 0, rain: 0, city: 0, inTunnel: 0, wheelspin: 0, drift: false, cam: 0, braking: false });
    this.renderer.render(this.scene, this.camera);
  }

  private updateGarage(dt: number) {
    const G = this.garage;
    this.scene.environment && (G.scene.environment = this.scene.environment);
    if (G.auto) G.yaw += dt * 0.3;
    const y = 0.5 + Math.sin(G.pitch) * G.dist, r = Math.cos(G.pitch) * G.dist;
    G.cam.position.set(Math.sin(G.yaw) * r, y, Math.cos(G.yaw) * r);
    G.cam.lookAt(0, 0.55, 0);
    if (G.model) G.model.wheels.forEach((w) => { w.rotation.x += dt * 1.5; });
  }

  private updateTitle(dt: number) {
    this.titleT += dt;
    const p = this.player;
    const a = this.titleT * 0.12 + 0.6;
    this.camera.position.set(p.pos.x + Math.sin(a) * 7.5, 2.2, p.pos.z + Math.cos(a) * 7.5);
    this.camera.lookAt(p.pos.x, 0.9, p.pos.z);
    this.camera.near = 0.5; this.camera.fov = 52; this.camera.updateProjectionMatrix();
    this.syncRig(); this.applyCarVisuals(dt, 0);
    this.env.update(dt, this.camera, p.pos);
    this.updateWorldFx();
    this.traffic.update(dt, p, []);
    this.updateSmoke(dt);
    this.audio.update({ rpm: 0.15, throttle: 0, speed: 0, slip: 0, nitro: false, turbo: 0, rain: 0, city: 0.3, inTunnel: 0, wheelspin: 0, drift: false, cam: 0, braking: false });
  }

  private updateWorldFx() {
    const e = this.env;
    nightUniform.value = e.night;
    this.world.update(e.time, e.night, e.wet, e.snowAmt);
  }

  private syncRig() {
    const p = this.player, r = this.rig;
    r.rotation.order = 'YXZ';
    r.position.copy(p.pos); r.rotation.set(-p.pitch, p.yaw, p.roll);
  }

  private applyCarVisuals(dt: number, steerAdd: number) {
    const m = this.model, p = this.player;
    m.body.rotation.set(-p.accelF * 0.0035 - 0, 0, p.accelL * 0.0032);
    m.body.position.y = 0;
    const spin = (p.speed / m.wr) * dt;
    m.wheels.forEach((w) => { w.rotation.x += spin; });
    const st = -p.steer * 0.5 + steerAdd;
    m.steerPivots.forEach((s) => { s.rotation.y = st; });
    m.steeringWheel.rotation.z = -p.steer * 2.2;
    const light = clamp(this.env.night + this.env.dark * 0.6 + (this.env.fogD > 0.003 ? 0.6 : 0), 0, 1);
    m.headMats.forEach((h) => { h.emissiveIntensity = 0.5 + light * 3; });
    m.tailMat.emissiveIntensity = p.braking ? 4 : 0.6 + light * 1.4;
    this.lampOn += (light - this.lampOn) * Math.min(1, dt * 3);
    this.spots.forEach((s) => { s.intensity = this.lampOn * 260; });
    m.flames.forEach((f, i) => {
      f.visible = p.nitroOn; if (p.nitroOn) { const s = 0.7 + Math.random() * 0.7; f.scale.set(1 + Math.random() * 0.3, 1 + Math.random() * 0.3, s * (1.2 + (i ? 0.1 : 0))); }
    });
    if (m.neon) (m.neon.material as THREE.MeshBasicMaterial).opacity = 0.7 + Math.sin(this.env.time * 3) * 0.15;
  }

  private surfaceFor(tireKey: { dry: number; wet: number; snow: number } | null) {
    const e = this.env;
    const base = 1 - 0.2 * e.wet - 0.38 * e.snowAmt;
    if (!tireKey) return base;
    const tf = lerp(lerp(tireKey.dry, tireKey.wet, e.wet), tireKey.snow, e.snowAmt);
    return base * tf;
  }

  private step(dt: number) {
    const p = this.player, run = this.run;
    const c = readControls();
    // weather cycle
    if (this.save.settings.autoWeather && this.mode === 'play') {
      this.weatherT -= dt;
      if (this.weatherT < 0) {
        this.weatherT = 110 + Math.random() * 120;
        const bag: Weather[] = ['clear', 'clear', 'clear', 'cloudy', 'cloudy', 'rain', 'rain', 'storm', 'snow', 'fog'];
        this.env.setWeather(bag[(Math.random() * bag.length) | 0]);
      }
    }
    // controls
    const locked = run && run.state === 'countdown';
    p.ctrl.throttle = locked ? c.throttle : c.throttle; p.ctrl.brake = c.brake; p.ctrl.steer = c.steer; p.ctrl.handbrake = c.handbrake; p.ctrl.nitro = c.nitro;
    if (c.throttle > 0.05 && c.brake > 0.05 && p.speed < 2) { p.ctrl.brake = 0; }
    const tire = ({ street: { dry: 1, wet: 1, snow: 0.9 }, sport: { dry: 1.12, wet: 0.92, snow: 0.75 }, drift: { dry: 0.9, wet: 0.9, snow: 0.9 }, offroad: { dry: 0.94, wet: 1.12, snow: 1.25 } })[this.save.owned[this.save.selected].tire];
    p.surface = this.surfaceFor(tire);
    this.audio.horn(c.horn);
    if (c.horn) { for (const t of this.traffic.cars) if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) < 25) t.honk = 1; }
    p.update(dt, this.world);

    // mission countdown
    if (run) this.updateRun(dt, run);
    const racerVs = this.racers.map((r) => r.v);
    for (const r of this.racers) {
      r.v.surface = this.surfaceFor(null);
      if (run && run.route && !r.v.frozen) {
        const pp = this.progressOf(r.ai.idx * run.route.spacing, run);
        const diff = pp - this.playerProgress(run);
        r.ai.drive(r.v, run.route, dt, 1 - clamp(diff / 900, -0.07, 0.07), this.traffic, [p, ...racerVs]);
      } else if (run?.route && r.v.frozen) { r.v.ctrl.throttle = 0; r.v.ctrl.brake = 1; }
      r.v.update(dt, this.world);
      collideCars(p, { circles: (o) => r.v.circles(o), vx: r.v.vx, vz: r.v.vz, pos: r.v.pos, dyn: r.v });
    }
    for (let i = 0; i < this.racers.length; i++) for (let j = i + 1; j < this.racers.length; j++) {
      const b = this.racers[j].v;
      collideCars(this.racers[i].v, { circles: (o) => b.circles(o), vx: b.vx, vz: b.vz, pos: b.pos, dyn: b });
    }
    // traffic
    this.traffic.update(dt, p, racerVs);
    const tmp: number[] = [];
    for (const t of this.traffic.cars) {
      const dx = t.x - p.pos.x, dz = t.z - p.pos.z;
      if (dx * dx + dz * dz < 64) {
        collideCars(p, t as never);
        void tmp;
      }
      for (const r of this.racers) { const rx = t.x - r.v.pos.x, rz = t.z - r.v.pos.z; if (rx * rx + rz * rz < 64) collideCars(r.v, t as never); }
    }

    // env & visuals
    this.syncRig();
    this.env.update(dt, this.camera, p.pos);
    this.updateWorldFx();
    this.applyCarVisuals(dt, 0);
    for (const r of this.racers) this.syncRacer(r, dt);
    this.updateCamera(dt);
    this.updateEffects(dt);
    this.updateDrift(dt);
    this.updateMarkers(dt);
    this.updateAudio();
    p.pos.y += 0;
    this.save.km += (Math.abs(p.speed) * dt) / 1000;
    this.cooldown -= dt;
  }

  private syncRacer(r: Racer, dt: number) {
    const v = r.v;
    r.rig.position.copy(v.pos); r.rig.rotation.set(-v.pitch, v.yaw, v.roll);
    const m = r.model, spin = (v.speed / m.wr) * dt;
    m.wheels.forEach((w) => { w.rotation.x += spin; });
    m.steerPivots.forEach((s) => { s.rotation.y = -v.steer * 0.5; });
    m.body.rotation.set(-v.accelF * 0.0035, 0, v.accelL * 0.0032);
    const light = clamp(this.env.night + this.env.dark * 0.6, 0, 1);
    m.headMats.forEach((h) => { h.emissiveIntensity = 0.5 + light * 3; });
    m.tailMat.emissiveIntensity = v.braking ? 4 : 0.6 + light * 1.4;
    m.flames.forEach((f) => { f.visible = v.nitroOn; if (v.nitroOn) f.scale.set(1, 1, 0.8 + Math.random() * 0.8); });
  }

  // progress along race route in meters
  private progressOf(m: number, run: Run) { return run.route ? m : 0; }
  private playerProgress(run: Run) {
    if (!run.route) return 0;
    const r = run.route, p = this.player;
    const last = run.lastCpIdx, next = run.cps[run.cpIdx];
    if (!next) return r.total;
    const segLen = (next.idx - last) * r.spacing;
    const d = Math.hypot(next.x - p.pos.x, next.z - p.pos.z);
    return last * r.spacing + clamp(segLen - d, 0, segLen);
  }

  private updateRun(dt: number, run: Run) {
    const p = this.player, d = run.def;
    if (run.state === 'countdown') {
      const prev = Math.ceil(run.cd);
      run.cd -= dt;
      const cur = Math.ceil(run.cd);
      if (cur !== prev && cur >= 1 && cur <= 3) this.audio.beep(660, 0.12);
      if (run.cd <= 0) {
        run.state = 'running'; this.audio.beep(1320, 0.4, 0.15); p.frozen = false;
        for (const r of this.racers) r.v.frozen = false;
        this.toast('شروع!', 'good');
      }
      return;
    }
    if (run.state === 'finished') {
      return;
    }
    run.t += dt;
    const next = run.cps[run.cpIdx];
    // checkpoint marks
    this.cpMarks.forEach((m, i) => {
      const c = run.cps[run.cpIdx + i];
      if (c && !(d.type === 'race' && i === 1 && false)) { m.visible = true; m.position.set(c.x, groundHeight(c.x, c.z) + 0.1, c.z); m.rotation.y += dt * 0.5; } else m.visible = false;
    });
    if (d.type === 'race') {
      const r = run.route!;
      if (next && Math.hypot(next.x - p.pos.x, next.z - p.pos.z) < 24) {
        run.lastCpIdx = next.idx; run.cpIdx++; this.audio.beep(988, 0.1);
        if (run.cpIdx >= run.cps.length) {
          const pos = 1 + this.racers.filter((x) => x.finished).length;
          run.playerFinished = true; this.finishRun(true, [], pos);
        }
      }
      for (const rc of this.racers) {
        if (!rc.finished) { rc.time = run.t; if (rc.ai.idx >= r.n - 6) { rc.finished = true; rc.time = run.t; } }
      }
    } else {
      run.timeLeft -= dt;
      if (run.timeLeft <= 0 && d.type !== 'drift') { this.finishRun(false, ['زمان تمام شد!']); return; }
      if (d.type === 'drift') {
        if (run.timeLeft <= 0) { this.finishRun(this.driftTotalNow() >= d.driftTarget!, [`امتیاز دریفت: ${fa(Math.floor(this.driftTotalNow()))}`, `هدف: ${fa(d.driftTarget!)}`]); return; }
        if (this.driftTotalNow() >= d.driftTarget!) { this.finishRun(true, [`امتیاز دریفت: ${fa(Math.floor(this.driftTotalNow()))}`]); return; }
      } else if (next) {
        const dist = Math.hypot(next.x - p.pos.x, next.z - p.pos.z);
        if (d.type === 'speed') {
          if (dist < 18) {
            const kmh = Math.abs(p.speed) * 3.6;
            if (kmh >= next.kmh!) { run.cpIdx++; this.audio.beep(1200, 0.15); this.toast(`✔ ${fa(Math.round(kmh))} km/h`, 'good'); if (run.cpIdx >= run.cps.length) this.finishRun(true, ['هر سه رادار با موفقیت رد شد!']); }
            else { this.finishRun(false, [`سرعت شما ${fa(Math.round(kmh))} بود؛ حداقل ${fa(next.kmh!)} لازم بود.`]); return; }
          }
        } else if (dist < 20) {
          run.cpIdx++; this.audio.beep(988, 0.1);
          if (next.bonus) { run.timeLeft += next.bonus; this.toast(`+${fa(next.bonus)} ثانیه`, 'good'); }
          if (d.type === 'delivery' && run.cpIdx === 1) this.toast('📦 بسته برداشته شد! به مقصد برسید', 'good');
          if (run.cpIdx >= run.cps.length) this.finishRun(true, ['ماموریت با موفقیت انجام شد']);
        }
      }
    }
  }
  private driftTotalNow() { return (this.run?.driftTotal || 0) + this.driftScore * this.driftMult; }

  private updateDrift(dt: number) {
    const p = this.player, run = this.run;
    const active = !(run && run.state !== 'running' && run.def.type !== 'drift') ;
    if (p.drift && Math.abs(p.speed) > 8 && active && !p.frozen) {
      this.driftMult = 1 + Math.min(4, p.driftTime / 2.5);
      this.driftScore += Math.abs(p.slip) * Math.abs(p.speed) * 0.9 * dt;
      this.driftBank = 0.9;
    } else if (this.driftScore > 0) {
      this.driftBank -= dt;
      if (this.driftBank <= 0) {
        const pts = this.driftScore * this.driftMult;
        if (run && run.def.type === 'drift' && run.state === 'running') run.driftTotal += pts;
        else if (pts > 300) { const cash = Math.floor(pts * 0.04); this.save.money += cash; this.save.totalDrift += pts; this.toast(`دریفت ${fa(Math.floor(pts))} امتیاز | +${fa(cash)}$`, 'good'); this.emit({ type: 'money' }); }
        this.driftScore = 0; this.driftMult = 1;
      }
    }
  }

  private updateMarkers(dt: number) {
    const p = this.player;
    let hint = ''; let best = 1e9;
    const t = this.env.time;
    for (const m of this.markers) {
      const d = Math.hypot(m.x - p.pos.x, m.z - p.pos.z);
      m.group.visible = d < 1100 && !(this.run && m.kind === 'mission');
      if (m.group.visible) m.group.children[0].scale.setScalar(1 + Math.sin(t * 3) * 0.07);
      if (!this.run && d < best && d < 160) { best = d; hint = m.kind === 'garage' ? 'گاراژ' : missionById(m.id).name; }
      if (!this.run && this.cooldown <= 0 && d < 9 && Math.abs(p.speed) < 40) {
        if (m.kind === 'garage') { this.openGarage(); return; }
        this.startMission(m.id); return;
      }
    }
    this.hud.hint = hint ? `${hint} — ${fa(Math.round(best))} متر` : '';
    void dt;
  }

  // ---------- camera ----------
  private updateCamera(dt: number) {
    const p = this.player, cam = this.camera, C = this.cam, m = this.model;
    const sp = Math.abs(p.speed);
    let targetFov = 62 + clamp(sp, 0, 90) * 0.1 + (p.nitroOn ? 14 : 0);
    let near = 0.6;
    if (C.mode === 0) {
      const vy = Math.atan2(p.vx, p.vz);
      const tgt = sp > 7 && p.speed > 0 ? wrap(vy - p.yaw) * 0.55 + p.yaw : p.yaw;
      C.yaw += wrap(tgt - C.yaw) * Math.min(1, dt * 3.4);
      const dist = 5.6 + p.stats.len * 0.45 + sp * 0.012, h = 1.55 + p.stats.len * 0.12;
      const px = p.pos.x - Math.sin(C.yaw) * dist, pz = p.pos.z - Math.cos(C.yaw) * dist;
      const gy = groundHeight(px, pz);
      cam.position.set(px, Math.max(p.pos.y + h, gy + 0.9), pz);
      cam.lookAt(p.pos.x + Math.sin(C.yaw) * 4, p.pos.y + 0.15, p.pos.z + Math.cos(C.yaw) * 4);
    } else {
      near = 0.12; targetFov = (C.mode === 1 ? 74 : 68) + clamp(sp, 0, 90) * 0.1 + (p.nitroOn ? 12 : 0);
      this.rig.updateMatrixWorld(true);
      const base = C.mode === 1 ? m.eye : new THREE.Vector3(0, m.hood.y - 0.1, m.hood.z + 0.25);
      const pos = this.rig.localToWorld(base.clone());
      const look = this.rig.localToWorld(new THREE.Vector3(base.x - p.steer * 1.4, base.y - 0.05, base.z + 12));
      cam.position.copy(pos); cam.lookAt(look);
      C.yaw = p.yaw;
    }
    C.shake = Math.max(0, C.shake - dt * 2.2);
    const sh = C.shake * 0.35 + (p.nitroOn ? 0.03 : 0) + clamp(sp / 120, 0, 1) * 0.01;
    if (sh > 0.001) { cam.position.x += (Math.random() - 0.5) * sh; cam.position.y += (Math.random() - 0.5) * sh; cam.position.z += (Math.random() - 0.5) * sh; }
    C.fov += (targetFov - C.fov) * Math.min(1, dt * 4);
    if (Math.abs(cam.fov - C.fov) > 0.05 || cam.near !== near) { cam.fov = C.fov; cam.near = near; cam.updateProjectionMatrix(); }
    for (const o of this.model.hide) o.visible = C.mode !== 1;
  }

  // ---------- effects ----------
  private updateEffects(dt: number) {
    const p = this.player, m = this.model;
    const sp = Math.abs(p.speed);
    const ground = this.env.wet > 0.5 || this.env.snowAmt > 0.5;
    const slipping = (Math.abs(p.slip) > 3.2 && sp > 6) || p.wheelspin > 0.25 || (p.braking && sp > 24);
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), lx = Math.cos(p.yaw), lz = -Math.sin(p.yaw);
    for (let w = 0; w < 4; w++) {
      const lp = m.wheelPos[w];
      const wx = p.pos.x + lx * lp.x + fx * lp.z, wz = p.pos.z + lz * lp.x + fz * lp.z;
      const rear = w >= 2;
      const on = slipping && (rear || Math.abs(p.slip) > 5 || p.braking);
      this.skidMark(w, wx, p.pos.y + 0.045, wz, p.yaw, on);
      if (on && Math.random() < dt * 50) {
        const g = ground ? 0.85 : 0.8 + Math.random() * 0.15;
        this.puff(wx, p.pos.y + 0.2, wz, -p.vx * 0.15 + (Math.random() - 0.5), 0.7 + Math.random(), -p.vz * 0.15 + (Math.random() - 0.5), 1.1 + Math.random() * 0.6, 0.9, 3.4 + p.stats.drift, g, g, g);
      }
    }
    if (p.nitroOn) {
      for (const e of m.exhausts) {
        if (Math.random() < dt * 40) {
          const wx = p.pos.x + lx * e.x + fx * e.z, wz = p.pos.z + lz * e.x + fz * e.z;
          this.puff(wx, p.pos.y + e.y, wz, -fx * 8 + (Math.random() - 0.5), 0.2, -fz * 8 + (Math.random() - 0.5), 0.25, 0.5, 0.15, 0.4, 0.7, 1);
        }
      }
    }
    this.updateSmoke(dt);
    this.flameT += dt;
  }

  private updateAudio() {
    const p = this.player, e = this.env;
    const inCity = Math.abs(p.pos.x) < HALF + 50 && Math.abs(p.pos.z) < HALF + 50;
    const tt = -p.pos.z - 1130; const tunnel = p.pos.z < MZ0 && tt > 1050 && tt < 1250 ? 1 : 0;
    this.audio.update({
      rpm: p.rpm, throttle: p.ctrl.throttle, speed: p.speed, slip: p.slip, nitro: p.nitroOn, turbo: p.turbo, rain: e.rain, city: inCity ? 1 : 0.2,
      inTunnel: tunnel, wheelspin: p.wheelspin, drift: p.drift, cam: this.cam.mode, braking: p.braking,
    });
  }

  // ---------- HUD ----------
  buildHud(): HudState {
    const p = this.player, h = this.hud, run = this.run;
    h.speed = Math.round(Math.abs(p.speed) * 3.6); h.rpm = p.rpm; h.gear = p.gear; h.nitro = p.nitro; h.turbo = p.turbo; h.money = this.save.money;
    h.gearStr = p.speed < -0.5 ? 'R' : Math.abs(p.speed) < 0.5 && p.ctrl.throttle < 0.05 ? 'N' : String(p.gear);
    h.clock = this.env.clock(); const w = WEATHERS.find((x) => x.id === this.env.weather)!; h.weather = w.name; h.weatherIcon = w.icon; h.cam = this.cam.mode;
    h.nitroOn = p.nitroOn; h.boost = clamp((Math.abs(p.speed) - 35) / 60, 0, 1) * 0.5 + (p.nitroOn ? 0.5 : 0);
    h.driftScore = Math.floor(this.driftScore * this.driftMult); h.driftMult = this.driftMult;
    h.paused = this.paused;
    h.mission = null; h.arrow = null;
    if (run) {
      const d = run.def, lines: string[] = [];
      let timer = '';
      let tgt: { x: number; z: number } | null = null;
      if (d.type === 'race') {
        const pos = this.racePos(run);
        lines.push(`رتبه: ${fa(pos)} / ${fa(d.ai + 1)}`);
        lines.push(`چک‌پوینت: ${fa(Math.min(run.cpIdx + 1, run.cps.length))} / ${fa(run.cps.length)}`);
        if (d.laps && d.laps > 1) { const per = run.cps.length / d.laps; lines.push(`دور: ${fa(Math.min(d.laps, Math.floor(run.cpIdx / per) + 1))} / ${fa(d.laps)}`); }
        timer = this.fmt(run.t);
        tgt = run.cps[run.cpIdx] || null;
      } else {
        timer = this.fmt(Math.max(0, run.timeLeft));
        if (d.type === 'drift') { lines.push(`امتیاز: ${fa(Math.floor(this.driftTotalNow()))} / ${fa(d.driftTarget!)}`); }
        else if (d.type === 'speed') { const g = run.cps[run.cpIdx]; if (g) lines.push(`رادار ${fa(run.cpIdx + 1)}/${fa(run.cps.length)} — حداقل ${fa(g.kmh!)} km/h`); tgt = g || null; }
        else if (d.type === 'delivery') { lines.push(run.cpIdx === 0 ? '📦 به محل برداشت بروید' : '🏠 بسته را تحویل دهید'); tgt = run.cps[run.cpIdx] || null; }
        else { lines.push(`چک‌پوینت ${fa(Math.min(run.cpIdx + 1, run.cps.length))} / ${fa(run.cps.length)}`); tgt = run.cps[run.cpIdx] || null; }
      }
      h.mission = { name: d.name, icon: d.icon, lines, timer, state: run.state, countdown: run.state === 'countdown' ? (run.cd > 3 ? '' : run.cd > 0 ? fa(Math.ceil(run.cd)) : 'برو!') : '', color: d.color };
      if (tgt) {
        const dx = tgt.x - p.pos.x, dz = tgt.z - p.pos.z;
        h.arrow = wrap(Math.atan2(dx, dz) - this.cam.yaw) * (180 / Math.PI); h.arrowDist = Math.hypot(dx, dz);
      }
    }
    return h;
  }
  private racePos(run: Run) {
    const my = this.playerProgress(run); let pos = 1;
    for (const r of this.racers) { const pr = r.finished ? 1e9 : r.ai.idx * (run.route?.spacing || 4); if (pr > my) pos++; }
    return pos;
  }

  // ---------- minimap ----------
  drawMinimap(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const p = this.player, R = 300, s = (w * 0.5) / R;
    const cx = w / 2, cy = h * 0.58;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#10151c'; ctx.fillRect(0, 0, w, h);
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), lx = Math.cos(p.yaw), lz = -Math.sin(p.yaw);
    const tx = (x: number, z: number): [number, number] => {
      const rx = x - p.pos.x, rz = z - p.pos.z;
      return [cx - (rx * lx + rz * lz) * s, cy - (rx * fx + rz * fz) * s];
    };
    // river
    ctx.fillStyle = '#143b52';
    const rv = [tx(-HALF, RIVER_Z0), tx(HALF, RIVER_Z0), tx(HALF, RIVER_Z1), tx(-HALF, RIVER_Z1)];
    ctx.beginPath(); rv.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.fill();
    ctx.strokeStyle = '#5b6470'; ctx.lineWidth = Math.max(2, 20 * s);
    ctx.beginPath();
    for (let i = 0; i <= 16; i++) {
      const c = lineC(i);
      if (Math.abs(c - p.pos.x) < R * 1.3) { const a = tx(c, -HALF), b = tx(c, HALF); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
      if (Math.abs(c - p.pos.z) < R * 1.3) { const a = tx(-HALF, c), b = tx(HALF, c); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    }
    ctx.stroke();
    // mountain road
    ctx.strokeStyle = '#7a8594'; ctx.lineWidth = Math.max(2, 16 * s); ctx.beginPath();
    for (let t = 0; t <= MOUNT_LEN; t += 40) { const z = -(t + 1130), q = tx(roadX(z), z); t ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }
    ctx.stroke();
    // route
    const run = this.run;
    if (run?.route) {
      const r = run.route; ctx.strokeStyle = run.def.color; ctx.lineWidth = 3; ctx.beginPath();
      let first = true; const i0 = Math.max(0, this.racers[0]?.ai.idx ? 0 : 0);
      for (let i = i0; i < r.n; i += 3) { const q = tx(r.x[i], r.z[i]); if (Math.hypot(q[0] - cx, q[1] - cy) > w) { first = true; continue; } first ? ctx.moveTo(q[0], q[1]) : ctx.lineTo(q[0], q[1]); first = false; }
      ctx.globalAlpha = 0.55; ctx.stroke(); ctx.globalAlpha = 1;
    }
    // markers
    for (const m of this.markers) {
      if (this.run && m.kind === 'mission') continue;
      const q = tx(m.x, m.z); let X = q[0], Y = q[1];
      const d = Math.hypot(X - cx, Y - cy), maxd = w / 2 - 9; if (d > maxd) { X = cx + ((X - cx) / d) * maxd; Y = cy + ((Y - cy) / d) * maxd; }
      ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(X, Y, 5, 0, 7); ctx.fill(); ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke();
    }
    if (run) {
      const t = run.cps[run.cpIdx];
      if (t) { const q = tx(t.x, t.z); let X = q[0], Y = q[1]; const d = Math.hypot(X - cx, Y - cy), maxd = w / 2 - 9; if (d > maxd) { X = cx + ((X - cx) / d) * maxd; Y = cy + ((Y - cy) / d) * maxd; } ctx.fillStyle = '#ffe14d'; ctx.beginPath(); ctx.arc(X, Y, 6, 0, 7); ctx.fill(); }
    }
    ctx.fillStyle = '#ff4d4d';
    for (const r of this.racers) { const q = tx(r.v.pos.x, r.v.pos.z); ctx.beginPath(); ctx.arc(q[0], q[1], 4, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#9aa4b2';
    for (const c of this.traffic.cars) { const q = tx(c.x, c.z); if (Math.abs(q[0] - cx) < w && Math.abs(q[1] - cy) < h) ctx.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); }
    // player
    ctx.fillStyle = '#22d3ee'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(cx, cy - 9); ctx.lineTo(cx + 6, cy + 7); ctx.lineTo(cx, cy + 3); ctx.lineTo(cx - 6, cy + 7); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(w / 2, h / 2, w / 2 - 1, 0, 7); ctx.stroke();
  }

  // helpers for UI
  get ownedIds() { return Object.keys(this.save.owned); }
  roadHeight(t: number) { return roadH(t); }
}
export { MISSIONS };
