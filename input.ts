// Shared input state: keyboard + touch + tilt
export const input = {
  touch: { steer: 0, throttle: 0, brake: 0, hb: false, nitro: false, horn: false },
  keys: {} as Record<string, boolean>,
  tiltOn: false, tilt: 0, steerSens: 1,
  onAction: null as null | ((a: string) => void),
  gamepadSteer: 0,
};

const isIOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

export function initInput() {
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    input.keys[e.code] = true;
    if (e.code === 'KeyC') input.onAction?.('camera');
    if (e.code === 'KeyR') input.onAction?.('reset');
    if (e.code === 'Escape' || e.code === 'KeyP') input.onAction?.('pause');
    if (e.code === 'KeyG') input.onAction?.('garage');
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { input.keys[e.code] = false; });
  window.addEventListener('blur', () => { input.keys = {}; });
  window.addEventListener('devicemotion', (e) => {
    const g = e.accelerationIncludingGravity; if (!g || g.x == null || g.y == null) return;
    const ang = (screen.orientation && screen.orientation.angle) || (window as unknown as { orientation?: number }).orientation || 0;
    let gx = g.x, gy = g.y;
    if (isIOS) { gx = -gx; gy = -gy; }
    const a = ((ang % 360) + 360) % 360;
    const gu = a === 90 ? -gy : a === 270 ? gy : a === 180 ? -gx : gx;
    let s = -gu / 4.2;
    if (Math.abs(s) < 0.05) s = 0;
    input.tilt = Math.max(-1, Math.min(1, s));
  });
}

export async function enableTilt(): Promise<boolean> {
  const DM = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  try {
    if (DM && typeof DM.requestPermission === 'function') { const r = await DM.requestPermission(); return r === 'granted'; }
  } catch { return false; }
  return true;
}

export function readControls() {
  const k = input.keys, t = input.touch;
  let steer = (k.ArrowLeft || k.KeyA ? -1 : 0) + (k.ArrowRight || k.KeyD ? 1 : 0);
  if (t.steer !== 0) steer = t.steer;
  else if (input.tiltOn && steer === 0) steer = input.tilt;
  steer = Math.max(-1, Math.min(1, steer * input.steerSens));
  const throttle = Math.max(k.ArrowUp || k.KeyW ? 1 : 0, t.throttle);
  const brake = Math.max(k.ArrowDown || k.KeyS ? 1 : 0, t.brake);
  return {
    steer, throttle, brake,
    handbrake: !!k.Space || t.hb,
    nitro: !!(k.ShiftLeft || k.ShiftRight) || t.nitro,
    horn: !!k.KeyH || t.horn,
  };
}
