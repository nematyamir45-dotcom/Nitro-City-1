import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CARS, CarConfig, CarSpec, RimStyle } from './config';
import { glowTexture } from './textures';

export interface CarModel {
  root: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Group[]; // spinners FL FR RL RR
  steerPivots: THREE.Group[]; // FL FR
  wheelPos: THREE.Vector3[];
  headMats: THREE.MeshStandardMaterial[];
  tailMat: THREE.MeshStandardMaterial;
  steeringWheel: THREE.Object3D;
  hide: THREE.Object3D[];
  neon: THREE.Mesh | null;
  flames: THREE.Mesh[];
  exhausts: THREE.Vector3[];
  eye: THREE.Vector3;
  hood: THREE.Vector3;
  spec: CarSpec;
  wr: number;
  dispose: () => void;
}

interface Prof {
  xr: number; xf: number; x: (f: number) => number; belt: number; deck: number; roofY: number;
  body: THREE.BufferGeometry; glass: THREE.BufferGeometry; fenderY: number;
}

function extrude(pts: [number, number][], depth: number, bevel: number, lod: number) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const d = Math.max(0.01, depth - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: lod ? 1 : 3, curveSegments: 4 });
  g.translate(0, 0, -d / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

export function profiles(spec: CarSpec, lod: number): Prof {
  const { L, W, wb, wr, noseY, y0, cf, cft, crt, cr } = spec;
  const oh = L - wb;
  const xr = -wb / 2 - oh * 0.55, xf = wb / 2 + oh * 0.45;
  const total = xf - xr;
  const x = (f: number) => xr + f * total;
  const ra = wr + 0.07;
  const minTop = wr * 2 + 0.07 + 0.05;
  const belt = Math.max(spec.belt, minTop), deck = Math.max(spec.deck, minTop);
  const fenderY = Math.max(minTop, noseY + 0.08);
  const pts: [number, number][] = [];
  pts.push([xr, y0 + 0.06]);
  for (const xw of [-wb / 2, wb / 2]) {
    pts.push([xw - ra, y0]); pts.push([xw - ra, wr]);
    const steps = lod ? 5 : 10;
    for (let i = 1; i < steps; i++) { const a = Math.PI - (Math.PI * i) / steps; pts.push([xw + ra * Math.cos(a), wr + ra * Math.sin(a)]); }
    pts.push([xw + ra, wr]); pts.push([xw + ra, y0]);
  }
  pts.push([xf, y0 + 0.06]);
  pts.push([xf, noseY]);
  pts.push([wb / 2 + ra * 0.9, fenderY]);
  pts.push([x(cf), belt]);
  pts.push([x(cr), deck]);
  pts.push([xr, spec.tail]);
  const bevel = lod ? 0.04 : 0.07;
  const body = extrude(pts, W, bevel, lod);
  const roofY = spec.H;
  const gh = extrude([[x(cf), belt - 0.03], [x(cft), roofY - 0.02], [x(crt), roofY - 0.02], [x(cr), belt - 0.03]], W * 0.86, 0.035, lod);
  return { xr, xf, x, belt, deck, roofY, body, glass: gh, fenderY };
}

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
function addBox(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, cast = true) {
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = cast;
  parent.add(m); return m;
}
function strut(parent: THREE.Object3D, mat: THREE.Material, y1: number, z1: number, y2: number, z2: number, th: number, x: number) {
  const len = Math.hypot(y2 - y1, z2 - z1);
  const m = new THREE.Mesh(boxGeo, mat);
  m.scale.set(th, th, len); m.position.set(x, (y1 + y2) / 2, (z1 + z2) / 2);
  m.rotation.x = -Math.atan2(y2 - y1, z2 - z1);
  parent.add(m); return m;
}

let glowTex: THREE.Texture | null = null;

function makeWheel(spec: CarSpec, cfg: CarConfig, rimMat: THREE.Material, tireMat: THREE.Material, disposables: THREE.BufferGeometry[]) {
  const off = cfg.tire === 'offroad' ? 0.035 : 0;
  const R = spec.wr + off, tw = spec.tw;
  const rimR = spec.wr * 0.74;
  const g = new THREE.Group();
  // tire (lathe around Y, then to X axis)
  const pr: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 0.95, -tw / 2), new THREE.Vector2(R * 0.92, -tw / 2), new THREE.Vector2(R * 0.985, -tw * 0.38),
    new THREE.Vector2(R, -tw * 0.14), new THREE.Vector2(R, tw * 0.14), new THREE.Vector2(R * 0.985, tw * 0.38),
    new THREE.Vector2(R * 0.92, tw / 2), new THREE.Vector2(rimR * 0.95, tw / 2),
  ];
  const tg = new THREE.LatheGeometry(pr, 28); tg.rotateZ(Math.PI / 2); disposables.push(tg);
  const tire = new THREE.Mesh(tg, tireMat); tire.castShadow = true; g.add(tire);
  if (cfg.tire !== 'street') {
    const col = cfg.tire === 'sport' ? 0xd62828 : cfg.tire === 'drift' ? 0xffffff : 0xf2c200;
    const rg = new THREE.TorusGeometry(R * 0.86, 0.008, 4, 36); rg.rotateY(Math.PI / 2); disposables.push(rg);
    const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: col }));
    ring.position.x = tw / 2 - 0.004; g.add(ring);
  }
  // rim barrel
  const bg = new THREE.CylinderGeometry(rimR, rimR, tw * 0.8, 24, 1, true); bg.rotateZ(Math.PI / 2); disposables.push(bg);
  const dark = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(bg, dark));
  // rim face
  const xo = tw * 0.34;
  const face = new THREE.Group(); face.position.x = xo;
  const lipG = new THREE.TorusGeometry(rimR * 0.97, 0.016, 6, 32); lipG.rotateY(Math.PI / 2); disposables.push(lipG);
  face.add(new THREE.Mesh(lipG, rimMat));
  const style: RimStyle = cfg.rimStyle;
  const parts: THREE.BufferGeometry[] = [];
  const addSpokes = (n: number, w: number, th: number, len: number) => {
    for (let i = 0; i < n; i++) {
      const sg = new THREE.BoxGeometry(th, len, w); sg.translate(0, len / 2 + rimR * 0.1, 0);
      sg.rotateX((i / n) * Math.PI * 2); parts.push(sg);
    }
  };
  if (style === 'spoke5') addSpokes(5, 0.07, 0.025, rimR * 0.82);
  else if (style === 'spoke10') { addSpokes(10, 0.032, 0.02, rimR * 0.85); }
  else if (style === 'mesh') { addSpokes(18, 0.016, 0.014, rimR * 0.86); const r2 = new THREE.TorusGeometry(rimR * 0.55, 0.01, 4, 24); r2.rotateY(Math.PI / 2); parts.push(r2); }
  else { const dg = new THREE.CylinderGeometry(rimR * 0.93, rimR * 0.93, 0.02, 24); dg.rotateZ(Math.PI / 2); parts.push(dg); addSpokes(8, 0.03, 0.026, rimR * 0.9); }
  const hub = new THREE.CylinderGeometry(rimR * 0.2, rimR * 0.2, 0.04, 12); hub.rotateZ(Math.PI / 2); parts.push(hub);
  const merged = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; q.deleteAttribute('uv'); return q; }))!;
  parts.forEach((p) => p.dispose()); disposables.push(merged);
  face.add(new THREE.Mesh(merged, rimMat));
  g.add(face);
  // brake disc + caliper
  const dg2 = new THREE.CylinderGeometry(rimR * 0.82, rimR * 0.82, 0.02, 20); dg2.rotateZ(Math.PI / 2); disposables.push(dg2);
  const disc = new THREE.Mesh(dg2, new THREE.MeshStandardMaterial({ color: 0x70747a, metalness: 0.9, roughness: 0.4 }));
  disc.position.x = tw * 0.12; g.add(disc);
  const cal = new THREE.Mesh(boxGeo, new THREE.MeshStandardMaterial({ color: spec.price > 60000 ? 0xd62828 : 0x333333, roughness: 0.5 }));
  cal.scale.set(0.05, rimR * 0.5, rimR * 0.4); cal.position.set(tw * 0.2, 0, rimR * 0.55); g.add(cal);
  return g;
}

export function buildCar(spec: CarSpec, cfg: CarConfig): CarModel {
  const disposables: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const P = profiles(spec, 0);
  disposables.push(P.body, P.glass);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const fin = { gloss: [0.25, 0.32, 1], metal: [0.85, 0.28, 1], matte: [0.1, 0.78, 0], pearl: [0.7, 0.18, 1] }[cfg.finish];
  const paint = new THREE.MeshPhysicalMaterial({ color: cfg.paint, metalness: fin[0], roughness: fin[1], clearcoat: fin[2], clearcoatRoughness: 0.035, envMapIntensity: 1.35 });
  if (cfg.finish === 'pearl') { paint.sheen = 1; paint.sheenColor = new THREE.Color('#ffffff'); paint.sheenRoughness = 0.4; }
  const tintOp = [0.5, 0.75, 0.93][cfg.tint] ?? 0.75;
  const glass = new THREE.MeshStandardMaterial({ color: cfg.tint === 2 ? 0x020304 : 0x0b1218, metalness: 0.88, roughness: 0.065, transparent: true, opacity: tintOp, envMapIntensity: 1.4 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.55, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd0d4da, roughness: 0.15, metalness: 1 });
  const rimMat = new THREE.MeshStandardMaterial({ color: cfg.rimColor, roughness: 0.22, metalness: 0.92 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.92, metalness: 0 });
  const interior = new THREE.MeshStandardMaterial({ color: 0x17191d, roughness: 0.8 });
  const headMat1 = new THREE.MeshStandardMaterial({ color: 0xf5f5ff, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.2 });
  const headMat2 = new THREE.MeshStandardMaterial({ color: 0xf5f5ff, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.2 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff0000, emissiveIntensity: 0.5, roughness: 0.3 });
  mats.push(paint, glass, trim, chrome, rimMat, tireMat, interior, headMat1, headMat2, tailMat);

  const W = spec.W, { x, belt, roofY } = P;
  const bm = new THREE.Mesh(P.body, paint); bm.castShadow = true; bm.receiveShadow = true; body.add(bm);
  const gm = new THREE.Mesh(P.glass, glass); body.add(gm);
  // roof slab
  const rl = x(spec.cft) - x(spec.crt);
  const hide: THREE.Object3D[] = [];
  const roof = addBox(body, paint, W * 0.84, 0.05, rl + 0.12, 0, roofY + 0.01, (x(spec.cft) + x(spec.crt)) / 2);
  roof.castShadow = true; hide.push(roof);
  // pillars
  for (const sx of [-1, 1]) {
    hide.push(strut(body, paint, belt, x(spec.cf), roofY, x(spec.cft), 0.07, sx * W * 0.425));
    hide.push(strut(body, paint, belt, x(spec.cr), roofY, x(spec.crt), 0.09, sx * W * 0.425));
  }
  // interior
  const eyeZ = x(spec.cf) - (x(spec.cf) - x(spec.cr)) * 0.34;
  addBox(body, interior, W * 0.84, 0.16, 0.5, 0, belt - 0.06, x(spec.cf) - 0.28, false);
  addBox(body, interior, W * 0.8, 0.1, x(spec.cf) - x(spec.cr), 0, belt - 0.3, (x(spec.cf) + x(spec.cr)) / 2, false);
  for (const sx of [-1, 1]) {
    addBox(body, interior, 0.46, 0.1, 0.5, sx * W * 0.22, belt - 0.2, eyeZ - 0.3, false);
    addBox(body, interior, 0.46, 0.55, 0.1, sx * W * 0.22, belt + 0.05, eyeZ - 0.62, false);
  }
  const swg = new THREE.TorusGeometry(0.17, 0.021, 8, 20); disposables.push(swg);
  const sw = new THREE.Mesh(swg, interior);
  const swPivot = new THREE.Group(); swPivot.position.set(W * 0.22, belt + 0.12, x(spec.cf) - 0.52);
  swPivot.rotation.x = -1.1; swPivot.add(sw); body.add(swPivot);
  const eye = new THREE.Vector3(W * 0.22, Math.min(belt + 0.46, roofY - 0.13), eyeZ - 0.12);
  const hoodP = new THREE.Vector3(0, Math.max(P.fenderY + 0.75, belt + 0.6), x(spec.cf) - 0.5);

  // front / rear details
  const zf = P.xf, zr = P.xr;
  const nz = spec.noseY;
  addBox(body, trim, W * 0.5, 0.11, 0.06, 0, nz - 0.1, zf - 0.02); // grille
  addBox(body, trim, W * 0.95, 0.07, 0.34, 0, spec.y0 + 0.07, zf - 0.12); // splitter
  addBox(body, trim, W * 0.92, 0.12, 0.3, 0, spec.y0 + 0.1, zr + 0.1); // diffuser
  for (const sx of [-1, 1]) {
    addBox(body, trim, 0.07, 0.1, spec.wb * 0.78, sx * (W / 2 - 0.02), spec.y0 + 0.1, 0); // skirts
    const hl = sx < 0 ? headMat1 : headMat2;
    const hm = addBox(body, hl, 0.38, 0.075, 0.1, sx * (W / 2 - 0.3), nz + 0.01, zf - 0.1, false);
    hm.rotation.y = sx * 0.12;
    addBox(body, tailMat, W * 0.4, 0.07, 0.05, sx * (W * 0.27), spec.tail - 0.08, zr + 0.03, false);
    // mirrors
    hide.push(addBox(body, paint, 0.2, 0.09, 0.12, sx * (W / 2 + 0.07), belt + 0.1, x(spec.cf) - 0.08));
    // exhausts
    const eg = new THREE.CylinderGeometry(0.05, 0.05, 0.12, 12); eg.rotateX(Math.PI / 2); disposables.push(eg);
    const ex = new THREE.Mesh(eg, chrome); ex.position.set(sx * W * 0.3, spec.y0 + 0.12, zr + 0.02); body.add(ex);
  }
  addBox(body, tailMat, W * 0.12, 0.05, 0.05, 0, spec.tail - 0.1, zr + 0.03, false);
  addBox(body, new THREE.MeshStandardMaterial({ color: 0xf2f2f2 }), 0.5, 0.12, 0.02, 0, spec.tail - 0.22, zr - 0.005, false);

  // spoiler
  if (cfg.spoiler === 1) addBox(body, paint, W * 0.78, 0.05, 0.2, 0, P.deck + 0.05, zr + 0.28);
  else if (cfg.spoiler >= 2) {
    const h = cfg.spoiler === 2 ? 0.27 : 0.4;
    const wz = zr + 0.3;
    addBox(body, trim, W * 0.92, 0.045, cfg.spoiler === 3 ? 0.42 : 0.3, 0, P.deck + h, wz);
    for (const sx of [-1, 1]) {
      addBox(body, trim, 0.05, h, 0.12, sx * W * 0.28, P.deck + h / 2, wz);
      if (cfg.spoiler === 3) addBox(body, trim, 0.03, 0.22, 0.46, sx * W * 0.46, P.deck + h + 0.05, wz);
    }
  }

  // wheels
  const wheels: THREE.Group[] = [], steerPivots: THREE.Group[] = [], wheelPos: THREE.Vector3[] = [];
  const wxs = W / 2 - spec.tw / 2 + 0.03;
  const defs = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (const [sx, sz] of defs) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * wxs, spec.wr, sz * spec.wb / 2);
    const mirror = new THREE.Group(); mirror.scale.x = sx;
    const wheel = makeWheel(spec, cfg, rimMat, tireMat, disposables);
    mirror.add(wheel); pivot.add(mirror); root.add(pivot);
    wheels.push(wheel); if (sz > 0) steerPivots.push(pivot);
    wheelPos.push(pivot.position.clone());
  }

  // neon underglow
  let neon: THREE.Mesh | null = null;
  if (cfg.neon) {
    glowTex = glowTex || glowTexture();
    const ng = new THREE.PlaneGeometry(W * 1.35, spec.L * 1.2); ng.rotateX(-Math.PI / 2); disposables.push(ng);
    const nm = new THREE.MeshBasicMaterial({ map: glowTex, color: cfg.neon, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.95, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
    mats.push(nm);
    neon = new THREE.Mesh(ng, nm); neon.position.y = 0.06; root.add(neon);
  }

  // nitro flames
  const flames: THREE.Mesh[] = [];
  const exhausts: THREE.Vector3[] = [];
  const fg = new THREE.ConeGeometry(0.11, 1.6, 10, 1, true); fg.rotateX(-Math.PI / 2); fg.translate(0, 0, -0.8); disposables.push(fg);
  for (const sx of [-1, 1]) {
    const fm = new THREE.MeshBasicMaterial({ color: 0x66aaff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    mats.push(fm);
    const f = new THREE.Mesh(fg, fm); f.position.set(sx * W * 0.3, spec.y0 + 0.12, zr - 0.05); f.visible = false; root.add(f); flames.push(f);
    exhausts.push(new THREE.Vector3(sx * W * 0.3, spec.y0 + 0.12, zr - 0.1));
  }
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).material) return; });
  return {
    root, body, wheels, steerPivots, wheelPos, headMats: [headMat1, headMat2], tailMat, steeringWheel: sw, hide, neon, flames, exhausts,
    eye, hood: hoodP, spec, wr: spec.wr,
    dispose: () => { disposables.forEach((d) => d.dispose()); mats.forEach((m) => m.dispose()); },
  };
}

// ---------- Traffic cars: one merged mesh with vertex colors ----------
export const nightUniform = { value: 0 };
export function makeTrafficMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35, envMapIntensity: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightUniform;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aEmis;\nvarying float vEmis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmis = aEmis;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vEmis;\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vEmis * (0.5 + 2.0 * uNight);');
  };
  return m;
}
export const TRAFFIC_KINDS = ['aria', 'phantom', 'titan', 'nova', 'stallion'];
export const TRAFFIC_COLORS = ['#f2f2f2', '#c0c7d1', '#16181c', '#a01818', '#1f4fa8', '#f2b705', '#4b5a4b', '#8d99ae', '#ffffff', '#2b2f36'];
const tcache = new Map<string, THREE.BufferGeometry>();
function prep(g: THREE.BufferGeometry, color: THREE.Color, emis: number) {
  const q = g.index ? g.toNonIndexed() : g.clone();
  q.deleteAttribute('uv');
  const n = q.attributes.position.count;
  const col = new Float32Array(n * 3), em = new Float32Array(n);
  for (let i = 0; i < n; i++) { col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b; em[i] = emis; }
  q.setAttribute('color', new THREE.BufferAttribute(col, 3));
  q.setAttribute('aEmis', new THREE.BufferAttribute(em, 1));
  return q;
}
export function trafficGeometry(kind: string, colorIdx: number): THREE.BufferGeometry {
  const key = kind + colorIdx;
  const c = tcache.get(key);
  if (c) return c;
  const spec = CARS.find((s) => s.id === kind)!;
  const P = profiles(spec, 1);
  const col = new THREE.Color(TRAFFIC_COLORS[colorIdx % TRAFFIC_COLORS.length]);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(prep(P.body, col, 0));
  parts.push(prep(P.glass, new THREE.Color(0x0e141a), 0));
  const roof = new THREE.BoxGeometry(spec.W * 0.84, 0.05, P.x(spec.cft) - P.x(spec.crt) + 0.12);
  roof.translate(0, P.roofY + 0.01, (P.x(spec.cft) + P.x(spec.crt)) / 2);
  parts.push(prep(roof, col, 0));
  const xs = spec.W / 2 - spec.tw / 2 + 0.03;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const w = new THREE.CylinderGeometry(spec.wr, spec.wr, spec.tw, 12); w.rotateZ(Math.PI / 2); w.translate(sx * xs, spec.wr, sz * spec.wb / 2);
    parts.push(prep(w, new THREE.Color(0x151515), 0));
    const hub = new THREE.CylinderGeometry(spec.wr * 0.6, spec.wr * 0.6, spec.tw + 0.02, 10); hub.rotateZ(Math.PI / 2); hub.translate(sx * xs, spec.wr, sz * spec.wb / 2);
    parts.push(prep(hub, new THREE.Color(0x9aa0a8), 0));
    const hl = new THREE.BoxGeometry(0.38, 0.09, 0.1); hl.translate(sx * (spec.W / 2 - 0.3), spec.noseY + 0.01, P.xf - 0.08);
    if (sz > 0) parts.push(prep(hl, new THREE.Color(1, 0.95, 0.8), 1)); else hl.dispose();
    const tl = new THREE.BoxGeometry(spec.W * 0.4, 0.08, 0.06); tl.translate(sx * spec.W * 0.27, spec.tail - 0.08, P.xr + 0.03);
    if (sz > 0) parts.push(prep(tl, new THREE.Color(1, 0.05, 0.03), 1)); else tl.dispose();
  }
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose()); P.body.dispose(); P.glass.dispose(); roof.dispose();
  g.computeBoundingSphere();
  tcache.set(key, g);
  return g;
}
