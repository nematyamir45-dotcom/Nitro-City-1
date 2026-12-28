import * as THREE from 'three';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c: HTMLCanvasElement, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 8;
  return t;
}
function noiseFill(ctx: CanvasRenderingContext2D, w: number, h: number, base: number, amp: number, count: number) {
  ctx.fillStyle = `rgb(${base},${base},${base})`;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const v = base + (Math.random() - 0.5) * amp;
    ctx.fillStyle = `rgba(${v},${v},${v},0.6)`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

// road strip: u across (20 m), v along (20 m per repeat)
export function roadTexture() {
  const w = 256, h = 256, c = canvas(w, h), g = c.getContext('2d')!;
  noiseFill(g, w, h, 52, 40, 9000);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 6; i++) g.fillRect(w * (0.25 + (i % 2) * 0.5) - 10 + Math.random() * 6, 0, 18, h); // tire wear
  g.fillStyle = '#e9e9e2';
  g.fillRect(w * 0.035, 0, 6, h); g.fillRect(w * 0.965 - 6, 0, 6, h);
  g.fillStyle = '#f3d22b';
  g.fillRect(w * 0.5 - 7, 0, 4, h * 0.0); // placeholder (dashes below)
  g.fillStyle = '#ececec';
  g.fillRect(w * 0.5 - 3, 0, 6, h * 0.3); g.fillRect(w * 0.5 - 3, h * 0.5, 6, h * 0.3);
  const t = tex(c); return t;
}
export function intersectionTexture() {
  const c = canvas(64, 64), g = c.getContext('2d')!;
  noiseFill(g, 64, 64, 52, 40, 800);
  return tex(c);
}
export function zebraTexture() {
  const c = canvas(128, 128), g = c.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, 128, 128);
  g.fillStyle = 'rgba(240,240,235,0.92)';
  for (let i = 0; i < 8; i++) g.fillRect(i * 16 + 3, 0, 9, 128);
  return tex(c);
}
export function concreteTexture(base = 150) {
  const c = canvas(128, 128), g = c.getContext('2d')!;
  noiseFill(g, 128, 128, base, 50, 2500);
  g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1;
  g.strokeRect(0.5, 0.5, 127, 127); g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
  return tex(c);
}
export function grassTexture() {
  const c = canvas(128, 128), g = c.getContext('2d')!;
  noiseFill(g, 128, 128, 170, 90, 5000);
  return tex(c);
}
export function detailTexture() {
  const c = canvas(256, 256), g = c.getContext('2d')!;
  noiseFill(g, 256, 256, 185, 110, 14000);
  return tex(c);
}
export function waterNormal() {
  const w = 128, c = canvas(w, w), g = c.getContext('2d')!;
  const im = g.createImageData(w, w);
  const hf = (x: number, y: number) => Math.sin(x * 0.2 * Math.PI / 4 * 4 / 1) * 0 + Math.sin((x / w) * Math.PI * 8) * Math.cos((y / w) * Math.PI * 6) + 0.5 * Math.sin((x / w + y / w) * Math.PI * 14);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const dx = hf(x + 1, y) - hf(x - 1, y), dy = hf(x, y + 1) - hf(x, y - 1);
    const i = (y * w + x) * 4;
    im.data[i] = 128 + dx * 40; im.data[i + 1] = 128 + dy * 40; im.data[i + 2] = 255; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  return tex(c, false);
}
export function cloudNoise() {
  const w = 256, c = canvas(w, w), g = c.getContext('2d')!;
  const im = g.createImageData(w, w);
  const grid = 16, vals: number[] = [];
  for (let i = 0; i < grid * grid; i++) vals.push(Math.random());
  const v = (x: number, y: number) => vals[(((y % grid) + grid) % grid) * grid + (((x % grid) + grid) % grid)];
  const sm = (x: number, y: number, cells: number) => {
    const fx = (x / w) * cells, fy = (y / w) * cells, ix = Math.floor(fx), iy = Math.floor(fy);
    const ux = fx - ix, uy = fy - iy, sx = ux * ux * (3 - 2 * ux), sy = uy * uy * (3 - 2 * uy);
    const a = v(ix, iy), b = v(ix + 1, iy), cc = v(ix, iy + 1), d = v(ix + 1, iy + 1);
    return a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
  };
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const n = sm(x, y, 4) * 0.5 + sm(x, y, 8) * 0.3 + sm(x, y, 16) * 0.2;
    const i = (y * w + x) * 4;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = n * 255; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  const t = tex(c, false); return t;
}
export function glowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = canvas(64, 64), g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.45)')); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return tex(c, true, false);
}
export function smokeTexture() {
  const c = canvas(64, 64), g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return tex(c, true, false);
}
export function beamTexture() {
  const c = canvas(32, 128), g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.85)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 128);
  return tex(c, true, false);
}

// Building facade: 8 columns x 16 rows. returns [map, emissiveMap]
export function facadeTextures(kind: 'concrete' | 'glass'): [THREE.Texture, THREE.Texture] {
  const W = 256, H = 512, cw = W / 8, ch = H / 16;
  const a = canvas(W, H), b = canvas(W, H);
  const g = a.getContext('2d')!, e = b.getContext('2d')!;
  g.fillStyle = kind === 'concrete' ? '#d9d6cf' : '#26323d'; g.fillRect(0, 0, W, H);
  e.fillStyle = '#000'; e.fillRect(0, 0, W, H);
  if (kind === 'concrete') { for (let i = 0; i < 3000; i++) { const v = 190 + Math.random() * 50; g.fillStyle = `rgb(${v},${v - 3},${v - 8})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 2); } }
  const warm = ['#ffd68a', '#ffe9b8', '#fff3d6', '#bfe3ff', '#ffc27a'];
  for (let r = 0; r < 16; r++) for (let c = 0; c < 8; c++) {
    const x = c * cw, y = r * ch;
    const lit = Math.random() < 0.38;
    if (kind === 'concrete') {
      const gr = g.createLinearGradient(0, y, 0, y + ch);
      gr.addColorStop(0, '#3d5468'); gr.addColorStop(1, '#16222e');
      g.fillStyle = gr; g.fillRect(x + 5, y + 6, cw - 10, ch - 12);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 5, y + 6, cw - 10, 4);
      if (lit) { const col = warm[(Math.random() * warm.length) | 0]; e.fillStyle = col; e.fillRect(x + 6, y + 7, cw - 12, ch - 14); }
    } else {
      const gr = g.createLinearGradient(x, y, x + cw, y + ch);
      gr.addColorStop(0, '#5f86a8'); gr.addColorStop(0.5, '#27445c'); gr.addColorStop(1, '#10202e');
      g.fillStyle = gr; g.fillRect(x + 1.5, y + 1.5, cw - 3, ch - 3);
      if (lit) { const col = warm[(Math.random() * warm.length) | 0]; e.fillStyle = col; e.fillRect(x + 3, y + 3, cw - 6, ch - 6); }
    }
  }
  const t1 = tex(a), t2 = tex(b);
  return [t1, t2];
}
