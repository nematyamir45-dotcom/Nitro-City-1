import { useEffect, useRef, useState } from 'react';
import { Game, GameEvent, ResultInfo } from './game/engine';
import { Hud, useHud } from './ui/Hud';
import { TouchControls } from './ui/Touch';
import { Garage } from './ui/Garage';
import { Loading, Missions, Pause, Result, SettingsPanel, Title, WeatherPanel } from './ui/Panels';

let game: Game | null = null;
let started = false;

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [load, setLoad] = useState({ text: 'در حال بارگذاری…', pct: 0 });
  const [mode, setMode] = useState<'title' | 'play' | 'garage'>('title');
  const [paused, setPaused] = useState(false);
  const [sub, setSub] = useState<string>('main');
  const [result, setResult] = useState<ResultInfo | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string; kind: string }[]>([]);
  const [portrait, setPortrait] = useState(false);
  const [err, setErr] = useState('');
  const [, force] = useState(0);
  const [titleSub, setTitleSub] = useState<string | null>(null);
  const tid = useRef(0);

  const handle = (e: GameEvent) => {
    if (e.type === 'loading') setLoad({ text: e.text, pct: e.pct });
    else if (e.type === 'ready') setReady(true);
    else if (e.type === 'mode') { setMode(e.mode); setPaused(!!game?.paused); if (!game?.paused) setSub('main'); }
    else if (e.type === 'result') setTimeout(() => setResult(e.result), 900);
    else if (e.type === 'toast') {
      const id = ++tid.current; setToasts((t) => [...t.slice(-2), { id, text: e.text, kind: e.kind || 'info' }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
    } else if (e.type === 'money') force((x) => x + 1);
  };

  useEffect(() => {
    if (!game) {
      try {
        game = new Game(canvasRef.current!, handle);
      } catch (e) { setErr(String(e)); return; }
    } else game.emit = handle;
    (window as unknown as { __game: Game }).__game = game;
    if (!started) {
      started = true;
      game.init().catch((e) => { console.error(e); setErr('خطا در راه‌اندازی WebGL: ' + String(e?.message || e)); });
    } else setReady(true);
    const mq = () => setPortrait(window.innerHeight > window.innerWidth && window.matchMedia('(pointer: coarse)').matches);
    mq(); window.addEventListener('resize', mq);
    return () => window.removeEventListener('resize', mq);
  }, []);

  const g = game;
  const hud = useHud(g as Game, ready && mode === 'play');
  const touchDevice = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  const start = () => {
    const d = document.documentElement;
    if (touchDevice && !document.fullscreenElement) d.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {})).catch(() => {});
    g!.startGame();
  };

  return (
    <div className="fixed inset-0 bg-black overflow-hidden select-none" style={{ touchAction: 'none', fontFamily: "Vazirmatn, Tahoma, 'Segoe UI', sans-serif" }} dir="rtl">
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" style={{ touchAction: 'none' }} />
      {err && <div className="absolute inset-0 z-[60] flex items-center justify-center bg-slate-950 text-white p-8 text-center">{err}<br />لطفاً از مرورگر Chrome به‌روز استفاده کنید.</div>}
      {!ready && !err && <Loading text={load.text} pct={load.pct} />}
      {ready && g && (<>
        {mode === 'title' && !titleSub && <Title game={g} onStart={start} onGarage={() => { g.audio.init(); g.openGarage(); }} onSettings={() => setTitleSub('settings')} />}
        {mode === 'title' && titleSub === 'settings' && <SettingsPanel game={g} onBack={() => setTitleSub(null)} />}
        {mode === 'play' && hud && <Hud game={g} h={hud} />}
        {mode === 'play' && !paused && !result && g.save.settings.showTouch && touchDevice && <TouchControls game={g} tilt={g.save.settings.tilt} />}
        {mode === 'garage' && <Garage game={g} onExit={() => g.closeGarage()} />}
        {mode === 'play' && paused && !result && sub === 'main' && <Pause game={g} go={setSub} onResume={() => g.setPaused(false)} />}
        {mode === 'play' && paused && !result && sub === 'missions' && <Missions game={g} onBack={() => setSub('main')} />}
        {mode === 'play' && paused && !result && sub === 'weather' && <WeatherPanel game={g} onBack={() => setSub('main')} />}
        {mode === 'play' && paused && !result && sub === 'settings' && <SettingsPanel game={g} onBack={() => setSub('main')} />}
        {result && <Result r={result} onClose={() => { setResult(null); g.endResult(); }} />}
        <div className="absolute left-1/2 -translate-x-1/2 z-50 flex flex-col items-center gap-2 pointer-events-none" style={{ top: '26%' }}>
          {toasts.map((t) => (
            <div key={t.id} className={`px-5 py-2 rounded-full font-bold text-sm text-white border backdrop-blur ${t.kind === 'good' ? 'bg-emerald-600/80 border-emerald-300' : t.kind === 'bad' ? 'bg-red-600/80 border-red-300' : 'bg-slate-800/85 border-white/30'}`} style={{ animation: 'pop .25s ease-out' }}>{t.text}</div>
          ))}
        </div>
        {portrait && mode !== 'garage' && <div className="absolute top-0 inset-x-0 z-[55] bg-amber-500 text-black text-center text-sm font-bold py-1" onClick={() => setPortrait(false)}>📱 برای تجربه‌ی بهتر گوشی را افقی کنید (لمس برای بستن)</div>}
      </>)}
    </div>
  );
}
