import { LANE, MOUNT_LEN, lineC, roadSlope, roadX } from './terrain';
import { Route, gridRoute, mountainRoute } from './ai';

export type MType = 'race' | 'timeattack' | 'drift' | 'speed' | 'delivery';
export interface MissionDef {
  id: string; name: string; desc: string; type: MType; reward: number; color: string; icon: string;
  ai: number; skill: number; laps?: number; aiCars?: string[];
  time?: number; driftTarget?: number; gates?: { x: number; z: number; kmh: number }[];
  cps?: { x: number; z: number; bonus?: number }[];
  route?: () => Route; start: { x: number; z: number; yaw: number };
  mountain?: 'up' | 'down';
}

const gx = (i: number) => lineC(i), gz = (j: number) => lineC(j);
// helper: position in right lane of a grid road
const laneN = (i: number, j: number) => ({ x: gx(i) + LANE, z: gz(j) }); // heading north (-z)

function mountPt(t: number, lane = LANE) {
  const z = -(t + 1130), cx = roadX(z), sl = roadSlope(z), l = Math.hypot(1, sl);
  return { x: cx + lane / l, z: z - (sl * lane) / l };
}

export const MISSIONS: MissionDef[] = [
  { id: 'sprint', name: 'اسپرینت مرکز شهر', desc: 'مسابقه‌ی نقطه‌به‌نقطه با ۳ رقیب در خیابان‌های شلوغ شهر.', type: 'race', reward: 9000, color: '#ffd23f', icon: '🏁',
    ai: 3, skill: 0.72, aiCars: ['aria', 'nova', 'stallion'], route: () => gridRoute([[6, 6], [6, 2], [11, 2], [11, 7], [8, 7]]),
    start: { ...laneN(6, 6), yaw: Math.PI } },
  { id: 'circuit', name: 'پیست خیابانی', desc: 'دو دور کامل دور مرکز شهر؛ با ۴ رقیب سرسخت.', type: 'race', reward: 16000, color: '#ff4d6d', icon: '🔁',
    ai: 4, skill: 0.82, laps: 2, aiCars: ['nova', 'stallion', 'phantom', 'zephyr'], route: () => gridRoute([[6, 5], [9, 5], [9, 8], [6, 8], [6, 5]], 2),
    start: { x: gx(6) - LANE, z: gz(5) + 20, yaw: 0 } },
  { id: 'bridge', name: 'مسابقه‌ی پل بزرگ', desc: 'مسیر مستقیم و سریع از روی پل رودخانه؛ نیترو را فراموش نکنید!', type: 'race', reward: 20000, color: '#4cc9f0', icon: '🌉',
    ai: 5, skill: 0.85, aiCars: ['nova', 'phantom', 'titan', 'zephyr', 'apex'], route: () => gridRoute([[8, 2], [8, 14], [12, 14]]),
    start: { x: gx(8) - LANE, z: gz(2), yaw: 0 } },
  { id: 'climb', name: 'صعود به قله', desc: 'جاده‌ی پیچ‌درپیچ کوهستان و عبور از تونل تا قله.', type: 'race', reward: 26000, color: '#80ed99', icon: '⛰️',
    ai: 3, skill: 0.84, aiCars: ['stallion', 'zephyr', 'apex'], route: () => mountainRoute(true), mountain: 'up',
    start: { ...mountPt(10), yaw: Math.PI } },
  { id: 'downhill', name: 'سرازیری مرگ', desc: 'از قله تا شهر؛ سرعت بالا، ترمز دیرتر!', type: 'race', reward: 34000, color: '#f72585', icon: '💀',
    ai: 4, skill: 0.9, aiCars: ['zephyr', 'apex', 'hyperion', 'stallion'], route: () => mountainRoute(false), mountain: 'down',
    start: { ...mountPt(MOUNT_LEN - 40, -LANE), yaw: 0 } },
  { id: 'pro', name: 'لیگ حرفه‌ای شبانه', desc: 'سخت‌ترین مسابقه با ۵ راننده‌ی حرفه‌ای در دو دور.', type: 'race', reward: 60000, color: '#b5179e', icon: '🏆',
    ai: 5, skill: 0.97, laps: 2, aiCars: ['apex', 'hyperion', 'zephyr', 'apex', 'phantom'], route: () => gridRoute([[5, 3], [11, 3], [11, 6], [5, 6], [5, 3]], 2),
    start: { x: gx(5) - LANE, z: gz(3) + 20, yaw: 0 } },
  { id: 'timeattack', name: 'حمله‌ی زمانی', desc: 'از همه‌ی چک‌پوینت‌ها قبل از اتمام زمان عبور کنید. با هر چک‌پوینت زمان اضافه می‌شود.', type: 'timeattack', reward: 12000, color: '#00f5d4', icon: '⏱️',
    ai: 0, skill: 0, time: 55,
    cps: [{ x: gx(3) + LANE, z: gz(11), bonus: 14 }, { x: gx(3) + LANE, z: gz(13), bonus: 12 }, { x: gx(6) - LANE, z: gz(13), bonus: 12 }, { x: gx(6) - LANE, z: gz(11), bonus: 12 }, { x: gx(10) - LANE, z: gz(11), bonus: 12 }, { x: gx(10) - LANE, z: gz(13), bonus: 12 }, { x: gx(13) + LANE, z: gz(13), bonus: 12 }],
    start: { x: gx(3) + LANE, z: gz(10), yaw: Math.PI } },
  { id: 'drift', name: 'چالش دریفت', desc: 'در ۹۰ ثانیه ۱۲٬۰۰۰ امتیاز دریفت جمع کنید. با ترمز دستی و گاز دریفت بزنید.', type: 'drift', reward: 11000, color: '#ff9e00', icon: '🌀',
    ai: 0, skill: 0, time: 90, driftTarget: 12000, start: { x: gx(8), z: gz(12), yaw: Math.PI / 2 } },
  { id: 'speed', name: 'رادار سرعت', desc: 'از سه رادار جاده‌ی شمالی با سرعت حداقل ۱۵۰، ۱۸۰ و ۲۱۰ کیلومتر بر ساعت عبور کنید.', type: 'speed', reward: 15000, color: '#e63946', icon: '📡',
    ai: 0, skill: 0, time: 80,
    gates: [{ ...mountPt(150, 4), kmh: 150 }, { ...mountPt(700, 4), kmh: 180 }, { ...mountPt(1500, 4), kmh: 210 }],
    start: { x: gx(8) + LANE, z: gz(0) + 300, yaw: Math.PI } },
  { id: 'delivery', name: 'تحویل فوری بسته', desc: 'بسته را از مبدأ بردارید و قبل از اتمام زمان به مقصد در آن‌سوی رودخانه برسانید.', type: 'delivery', reward: 10000, color: '#a0c4ff', icon: '📦',
    ai: 0, skill: 0, time: 75, cps: [{ x: gx(4) + LANE, z: gz(7) }, { x: gx(12) - LANE, z: gz(12) }],
    start: { x: gx(4) + LANE, z: gz(8), yaw: Math.PI } },
];
export const missionById = (id: string) => MISSIONS.find((m) => m.id === id)!;
