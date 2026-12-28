// ---------- Types & game data ----------
export type RimStyle = 'spoke5' | 'spoke10' | 'mesh' | 'disc';
export type TireType = 'street' | 'sport' | 'drift' | 'offroad';
export type Finish = 'gloss' | 'metal' | 'matte' | 'pearl';
export type EngineType = 'stock' | 'i4t' | 'v8' | 'v12';
export type Weather = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow' | 'fog';

export interface CarSpec {
  id: string;
  name: string;
  cls: string;
  price: number;
  desc: string;
  // geometry (meters)
  L: number; W: number; H: number; wb: number; wr: number; tw: number;
  noseY: number; belt: number; deck: number; tail: number;
  cf: number; cft: number; crt: number; cr: number; // cabin fractions from rear
  y0: number;
  // performance
  t100: number; top: number; grip: number; brake: number; mass: number;
  cyl: number; defaultColor: string; defaultSpoiler: number; awd: boolean;
}

export const CARS: CarSpec[] = [
  { id: 'aria', name: 'آریا S', cls: 'هاچ‌بک اسپرت', price: 0, desc: 'چابک و سبک؛ شروع عالی برای خیابان‌های شهر.',
    L: 4.05, W: 1.75, H: 1.46, wb: 2.55, wr: 0.31, tw: 0.205, noseY: 0.7, belt: 0.94, deck: 0.98, tail: 0.9,
    cf: 0.64, cft: 0.52, crt: 0.16, cr: 0.06, y0: 0.2, t100: 6.4, top: 215, grip: 1.0, brake: 1.0, mass: 1100,
    cyl: 4, defaultColor: '#d62828', defaultSpoiler: 1, awd: false },
  { id: 'nova', name: 'نوا GT', cls: 'کوپه اسپرت', price: 28000, desc: 'کوپه‌ی متعادل با فرمان‌پذیری عالی.',
    L: 4.5, W: 1.84, H: 1.31, wb: 2.65, wr: 0.335, tw: 0.245, noseY: 0.62, belt: 0.86, deck: 0.9, tail: 0.82,
    cf: 0.62, cft: 0.5, crt: 0.27, cr: 0.17, y0: 0.18, t100: 4.7, top: 262, grip: 1.08, brake: 1.1, mass: 1350,
    cyl: 6, defaultColor: '#1d6fe0', defaultSpoiler: 1, awd: false },
  { id: 'stallion', name: 'استالیون V8', cls: 'ماسل‌کار', price: 42000, desc: 'غرش V8 و قدرت خام؛ دریفت‌کار حرفه‌ای.',
    L: 4.85, W: 1.93, H: 1.34, wb: 2.75, wr: 0.35, tw: 0.275, noseY: 0.74, belt: 0.97, deck: 0.99, tail: 0.92,
    cf: 0.58, cft: 0.46, crt: 0.26, cr: 0.16, y0: 0.18, t100: 4.2, top: 285, grip: 0.92, brake: 1.0, mass: 1700,
    cyl: 8, defaultColor: '#f2a900', defaultSpoiler: 1, awd: false },
  { id: 'phantom', name: 'فانتوم LX', cls: 'سدان لوکس', price: 56000, desc: 'آرامش و شکوه؛ سدان لوکس با قدرت بالا.',
    L: 5.1, W: 1.9, H: 1.43, wb: 3.05, wr: 0.345, tw: 0.245, noseY: 0.76, belt: 0.99, deck: 1.01, tail: 0.94,
    cf: 0.66, cft: 0.55, crt: 0.3, cr: 0.19, y0: 0.2, t100: 4.8, top: 272, grip: 0.98, brake: 1.05, mass: 2000,
    cyl: 12, defaultColor: '#111418', defaultSpoiler: 0, awd: true },
  { id: 'titan', name: 'تایتان X', cls: 'شاسی‌بلند', price: 64000, desc: 'قدرتمند روی هر جاده؛ عالی برای باران و برف.',
    L: 4.8, W: 1.97, H: 1.78, wb: 2.9, wr: 0.39, tw: 0.275, noseY: 1.0, belt: 1.24, deck: 1.27, tail: 1.2,
    cf: 0.68, cft: 0.6, crt: 0.16, cr: 0.07, y0: 0.3, t100: 4.9, top: 240, grip: 1.04, brake: 1.0, mass: 2300,
    cyl: 8, defaultColor: '#3a4a3a', defaultSpoiler: 0, awd: true },
  { id: 'zephyr', name: 'زفیر R', cls: 'ماشین مسابقه', price: 95000, desc: 'ساخته‌شده برای پیست؛ چسبندگی خیره‌کننده.',
    L: 4.5, W: 1.99, H: 1.18, wb: 2.7, wr: 0.345, tw: 0.3, noseY: 0.5, belt: 0.75, deck: 0.8, tail: 0.74,
    cf: 0.58, cft: 0.46, crt: 0.3, cr: 0.2, y0: 0.12, t100: 3.4, top: 322, grip: 1.3, brake: 1.3, mass: 1150,
    cyl: 6, defaultColor: '#f4f4f4', defaultSpoiler: 3, awd: true },
  { id: 'apex', name: 'اپکس SS', cls: 'سوپر اسپرت', price: 170000, desc: 'موتور میانی و شتاب آنی؛ سوپراسپرت واقعی.',
    L: 4.55, W: 2.0, H: 1.14, wb: 2.7, wr: 0.35, tw: 0.32, noseY: 0.47, belt: 0.74, deck: 0.86, tail: 0.76,
    cf: 0.7, cft: 0.56, crt: 0.4, cr: 0.3, y0: 0.11, t100: 2.9, top: 348, grip: 1.25, brake: 1.3, mass: 1300,
    cyl: 10, defaultColor: '#7b2ff7', defaultSpoiler: 2, awd: true },
  { id: 'hyperion', name: 'هایپریون ONE', cls: 'هایپرکار', price: 340000, desc: 'اوج مهندسی؛ سریع‌ترین ماشین جهان.',
    L: 4.7, W: 2.04, H: 1.12, wb: 2.75, wr: 0.35, tw: 0.33, noseY: 0.45, belt: 0.72, deck: 0.88, tail: 0.76,
    cf: 0.68, cft: 0.54, crt: 0.38, cr: 0.26, y0: 0.1, t100: 2.3, top: 405, grip: 1.35, brake: 1.4, mass: 1250,
    cyl: 12, defaultColor: '#00c2a8', defaultSpoiler: 3, awd: true },
];

export const PAINTS = ['#d62828', '#f2a900', '#f4f4f4', '#111418', '#1d6fe0', '#00c2a8', '#7b2ff7', '#ff4fa3', '#2e7d32', '#ff6a00', '#8d99ae', '#5a2d0c', '#c0c7d1', '#0b3d91'];
export const RIM_COLORS = ['#c9ced6', '#111111', '#f2c200', '#d62828', '#1d6fe0', '#ffffff', '#b87333', '#00c2a8'];
export const NEON_COLORS = ['', '#00e5ff', '#ff2bd6', '#76ff03', '#ff3d00', '#7c4dff', '#ffffff'];
export const FINISHES: { id: Finish; name: string }[] = [
  { id: 'gloss', name: 'براق' }, { id: 'metal', name: 'متالیک' }, { id: 'matte', name: 'مات' }, { id: 'pearl', name: 'صدفی' },
];
export const RIM_STYLES: { id: RimStyle; name: string }[] = [
  { id: 'spoke5', name: '۵ پره' }, { id: 'spoke10', name: '۱۰ پره' }, { id: 'mesh', name: 'مش' }, { id: 'disc', name: 'دیسکی' },
];
export const TIRES: { id: TireType; name: string; price: number; dry: number; wet: number; snow: number; drift: number; desc: string }[] = [
  { id: 'street', name: 'خیابانی', price: 0, dry: 1.0, wet: 1.0, snow: 0.9, drift: 1, desc: 'متعادل برای همه شرایط' },
  { id: 'sport', name: 'اسپرت', price: 4500, dry: 1.12, wet: 0.92, snow: 0.75, drift: 0.9, desc: 'چسبندگی بالا روی خشک' },
  { id: 'drift', name: 'دریفت', price: 3500, dry: 0.9, wet: 0.9, snow: 0.9, drift: 1.35, desc: 'لغزش کنترل‌شده و دود بیشتر' },
  { id: 'offroad', name: 'آفرود/زمستانی', price: 3000, dry: 0.94, wet: 1.12, snow: 1.25, drift: 1, desc: 'عالی برای برف و باران' },
];
export const ENGINES: { id: EngineType; name: string; price: number; power: number; cyl: number; desc: string }[] = [
  { id: 'stock', name: 'کارخانه', price: 0, power: 1.0, cyl: 0, desc: 'موتور اصلی ماشین' },
  { id: 'i4t', name: '۴ سیلندر توربو', price: 12000, power: 1.07, cyl: 4, desc: 'سبک و تیز' },
  { id: 'v8', name: 'V8 بزرگ', price: 30000, power: 1.16, cyl: 8, desc: 'صدای غرنده و گشتاور زیاد' },
  { id: 'v12', name: 'V12 مسابقه‌ای', price: 65000, power: 1.26, cyl: 12, desc: 'جیغ بلند و قدرت بی‌نهایت' },
];
export const UPGRADES: { id: 'engine' | 'turbo' | 'nitro' | 'brakes' | 'susp'; name: string; base: number; desc: string }[] = [
  { id: 'engine', name: 'ارتقای موتور', base: 4000, desc: 'شتاب و سرعت نهایی' },
  { id: 'turbo', name: 'توربو', base: 3500, desc: 'افزایش قدرت در دور بالا' },
  { id: 'nitro', name: 'نیترو', base: 3000, desc: 'مخزن بزرگ‌تر و قدرت بیشتر' },
  { id: 'brakes', name: 'ترمز', base: 2500, desc: 'ترمزگیری قوی‌تر' },
  { id: 'susp', name: 'تعلیق', base: 2800, desc: 'فرمان‌پذیری و چسبندگی' },
];
export const MAX_UP = 3;

export interface CarConfig {
  paint: string; finish: Finish; rimStyle: RimStyle; rimColor: string; tire: TireType;
  tint: number; spoiler: number; neon: string; engine: EngineType;
  up: { engine: number; turbo: number; nitro: number; brakes: number; susp: number };
}

export function defaultConfig(spec: CarSpec): CarConfig {
  return { paint: spec.defaultColor, finish: 'gloss', rimStyle: 'spoke5', rimColor: '#c9ced6', tire: 'street',
    tint: 1, spoiler: spec.defaultSpoiler, neon: '', engine: 'stock', up: { engine: 0, turbo: 0, nitro: 0, brakes: 0, susp: 0 } };
}
export const carById = (id: string) => CARS.find((c) => c.id === id) || CARS[0];
export function upgradePrice(spec: CarSpec, id: string, nextLevel: number) {
  const u = UPGRADES.find((x) => x.id === id)!;
  return Math.round((u.base * nextLevel * (1 + spec.price / 90000)) / 100) * 100;
}

export interface Stats {
  vmax: number; a0: number; grip: number; brake: number; nitroPower: number; nitroUse: number;
  turbo: number; mass: number; cyl: number; wb: number; len: number; wid: number; steerBase: number; drift: number;
  rating: { speed: number; accel: number; handling: number; nitro: number };
}
export function computeStats(spec: CarSpec, cfg: CarConfig): Stats {
  const eng = ENGINES.find((e) => e.id === cfg.engine)!;
  const tire = TIRES.find((t) => t.id === cfg.tire)!;
  const u = cfg.up;
  const power = eng.power * (1 + 0.06 * u.engine + 0.025 * u.turbo);
  const vmax = (spec.top / 3.6) * (1 + 0.025 * u.engine + 0.015 * u.turbo) * (0.96 + 0.04 * eng.power);
  const a0 = ((100 / 3.6 / spec.t100) * 1.22) * power;
  const grip = spec.grip * (1 + 0.04 * u.susp);
  return {
    vmax, a0, grip, brake: spec.brake * (1 + 0.15 * u.brakes), nitroPower: 1.55 + 0.14 * u.nitro, nitroUse: 24 / (1 + 0.3 * u.nitro),
    turbo: 0.06 + 0.03 * u.turbo, mass: spec.mass, cyl: eng.cyl || spec.cyl, wb: spec.wb, len: spec.L, wid: spec.W,
    steerBase: 1, drift: tire.drift,
    rating: {
      speed: Math.min(100, (vmax * 3.6) / 4.2), accel: Math.min(100, (a0 / 15) * 100), handling: Math.min(100, grip * 62 + u.susp * 4),
      nitro: Math.min(100, 40 + u.nitro * 18),
    },
  };
}

export interface Settings {
  quality: 'low' | 'medium' | 'high'; sound: boolean; tilt: boolean; steerSens: number; camera: number;
  autoWeather: boolean; haptics: boolean; traffic: boolean; showTouch: boolean;
}
export interface SaveData {
  money: number; owned: Record<string, CarConfig>; selected: string; settings: Settings;
  done: Record<string, number>; totalDrift: number; km: number;
}

const KEY = 'nitro-city-save-v1';
export function loadSave(): SaveData {
  const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const def: SaveData = {
    money: 22000, owned: { aria: defaultConfig(CARS[0]) }, selected: 'aria', done: {}, totalDrift: 0, km: 0,
    settings: { quality: isMobile ? 'medium' : 'high', sound: true, tilt: false, steerSens: 1, camera: 0, autoWeather: true, haptics: true, traffic: true, showTouch: true },
  };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return def;
    const s = JSON.parse(raw);
    return { ...def, ...s, settings: { ...def.settings, ...(s.settings || {}) } };
  } catch { return def; }
}
export function writeSave(s: SaveData) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }

export const WEATHERS: { id: Weather; name: string; icon: string }[] = [
  { id: 'clear', name: 'آفتابی', icon: '☀️' }, { id: 'cloudy', name: 'ابری', icon: '☁️' }, { id: 'rain', name: 'باران', icon: '🌧️' },
  { id: 'storm', name: 'طوفان', icon: '⛈️' }, { id: 'snow', name: 'برف', icon: '❄️' }, { id: 'fog', name: 'مه', icon: '🌫️' },
];
export const fa = (n: number | string) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
export const money = (n: number) => fa(Math.round(n).toLocaleString('en-US')) + ' $';
