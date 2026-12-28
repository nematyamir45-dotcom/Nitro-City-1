// Fully synthesized audio via WebAudio (no external assets)
export class GameAudio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  enabled = true;
  private noiseBuf!: AudioBuffer;
  private osc: OscillatorNode[] = [];
  private eGain!: GainNode; private eFilter!: BiquadFilterNode; private eMix: GainNode[] = [];
  private intake!: GainNode; private intakeF!: BiquadFilterNode;
  private tireG!: GainNode; private tireF!: BiquadFilterNode;
  private windG!: GainNode; private windF!: BiquadFilterNode;
  private rainG!: GainNode; private cityG!: GainNode; private nitroG!: GainNode; private nitroF!: BiquadFilterNode;
  private turboO!: OscillatorNode; private turboG!: GainNode;
  private hornO: OscillatorNode[] = []; private hornG!: GainNode;
  private cyl = 4;

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC(); this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.enabled ? 0.8 : 0; this.master.connect(ctx.destination);
    // noise buffer
    const len = ctx.sampleRate * 2; this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.6 + last * 4; }
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.start(); return s; };
    // engine
    this.eFilter = ctx.createBiquadFilter(); this.eFilter.type = 'lowpass'; this.eFilter.frequency.value = 600; this.eFilter.Q.value = 1.2;
    const shaper = ctx.createWaveShaper(); const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = (i / 128) - 1; curve[i] = Math.tanh(x * 2.2); } shaper.curve = curve;
    this.eGain = ctx.createGain(); this.eGain.gain.value = 0;
    const types: OscillatorType[] = ['sawtooth', 'sawtooth', 'square'];
    types.forEach((t) => { const o = ctx.createOscillator(); o.type = t; const g = ctx.createGain(); g.gain.value = 0.3; o.connect(g); g.connect(shaper); o.start(); this.osc.push(o); this.eMix.push(g); });
    shaper.connect(this.eFilter); this.eFilter.connect(this.eGain); this.eGain.connect(this.master);
    this.intakeF = ctx.createBiquadFilter(); this.intakeF.type = 'bandpass'; this.intakeF.frequency.value = 800; this.intakeF.Q.value = 0.7;
    this.intake = ctx.createGain(); this.intake.gain.value = 0;
    const n1 = noise(); n1.connect(this.intakeF); this.intakeF.connect(this.intake); this.intake.connect(this.master);
    // tires
    this.tireF = ctx.createBiquadFilter(); this.tireF.type = 'bandpass'; this.tireF.frequency.value = 1400; this.tireF.Q.value = 2.5;
    this.tireG = ctx.createGain(); this.tireG.gain.value = 0;
    const n2 = noise(); n2.connect(this.tireF); this.tireF.connect(this.tireG); this.tireG.connect(this.master);
    // wind
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'lowpass'; this.windF.frequency.value = 400;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    const n3 = noise(); n3.connect(this.windF); this.windF.connect(this.windG); this.windG.connect(this.master);
    // rain
    const rf = ctx.createBiquadFilter(); rf.type = 'highpass'; rf.frequency.value = 1800;
    this.rainG = ctx.createGain(); this.rainG.gain.value = 0;
    const n4 = noise(); n4.connect(rf); rf.connect(this.rainG); this.rainG.connect(this.master);
    // city
    const cf = ctx.createBiquadFilter(); cf.type = 'lowpass'; cf.frequency.value = 220;
    this.cityG = ctx.createGain(); this.cityG.gain.value = 0;
    const n5 = noise(); n5.connect(cf); cf.connect(this.cityG); this.cityG.connect(this.master);
    // nitro
    this.nitroF = ctx.createBiquadFilter(); this.nitroF.type = 'bandpass'; this.nitroF.frequency.value = 900; this.nitroF.Q.value = 0.9;
    this.nitroG = ctx.createGain(); this.nitroG.gain.value = 0;
    const n6 = noise(); n6.connect(this.nitroF); this.nitroF.connect(this.nitroG); this.nitroG.connect(this.master);
    // turbo whistle
    this.turboO = ctx.createOscillator(); this.turboO.type = 'sine'; this.turboO.frequency.value = 2500;
    this.turboG = ctx.createGain(); this.turboG.gain.value = 0; this.turboO.connect(this.turboG); this.turboG.connect(this.master); this.turboO.start();
    // horn
    this.hornG = ctx.createGain(); this.hornG.gain.value = 0;
    const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1800;
    [415, 523].forEach((f) => { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(hf); o.start(); this.hornO.push(o); });
    hf.connect(this.hornG); this.hornG.connect(this.master);
  }

  setEnabled(on: boolean) { this.enabled = on; if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.05); }
  setCyl(c: number) { this.cyl = c; }

  update(s: { rpm: number; throttle: number; speed: number; slip: number; nitro: boolean; turbo: number; rain: number; city: number; inTunnel: number; wheelspin: number; drift: boolean; cam: number; braking: boolean }) {
    const ctx = this.ctx; if (!ctx) return;
    const t = ctx.currentTime;
    const rpm = 800 + s.rpm * 6800;
    const pitch = this.cyl >= 10 ? 0.42 : this.cyl >= 8 ? 0.5 : this.cyl >= 6 ? 0.7 : 1;
    const base = (rpm / 60) * (this.cyl / 2) * pitch;
    this.osc[0].frequency.setTargetAtTime(base, t, 0.03);
    this.osc[1].frequency.setTargetAtTime(base * 2.006, t, 0.03);
    this.osc[2].frequency.setTargetAtTime(base * 0.5, t, 0.03);
    const inside = s.cam === 1 ? 0.55 : 1;
    this.eFilter.frequency.setTargetAtTime((350 + s.rpm * 2600 + s.throttle * 1500) * (s.cam === 1 ? 0.7 : 1), t, 0.05);
    this.eGain.gain.setTargetAtTime((0.1 + 0.2 * s.throttle + 0.08 * s.rpm) * inside, t, 0.05);
    this.intakeF.frequency.setTargetAtTime(500 + s.rpm * 2500, t, 0.05);
    this.intake.gain.setTargetAtTime(s.throttle * 0.1 * (0.4 + s.rpm), t, 0.05);
    const sp = Math.abs(s.speed);
    const slipAmt = Math.min(1, Math.max(0, (Math.abs(s.slip) - 2) / 7)) + (s.wheelspin > 0.2 ? 0.5 : 0) + (s.braking && sp > 20 ? 0.25 : 0);
    this.tireG.gain.setTargetAtTime(Math.min(0.28, slipAmt * 0.22) * (sp > 3 ? 1 : 0), t, 0.04);
    this.tireF.frequency.setTargetAtTime(1100 + sp * 8 + (s.drift ? 500 : 0), t, 0.08);
    this.windG.gain.setTargetAtTime(Math.min(0.35, (sp / 90) ** 2 * 0.45) * (s.cam === 1 ? 0.5 : 1), t, 0.1);
    this.windF.frequency.setTargetAtTime(250 + sp * 14, t, 0.1);
    this.rainG.gain.setTargetAtTime(s.rain * 0.09 * (s.cam === 1 ? 0.8 : 1), t, 0.3);
    this.cityG.gain.setTargetAtTime(s.city * 0.09 + (s.inTunnel > 0 ? 0.12 : 0), t, 0.4);
    this.nitroG.gain.setTargetAtTime(s.nitro ? 0.28 : 0, t, 0.05);
    this.nitroF.frequency.setTargetAtTime(s.nitro ? 1400 + sp * 6 : 700, t, 0.2);
    this.turboO.frequency.setTargetAtTime(2200 + s.turbo * 3500, t, 0.08);
    this.turboG.gain.setTargetAtTime(s.turbo > 0.15 && s.throttle > 0.3 ? s.turbo * 0.025 : 0, t, 0.08);
  }

  horn(on: boolean) { if (!this.ctx) return; this.hornG.gain.setTargetAtTime(on ? 0.12 : 0, this.ctx.currentTime, 0.015); }

  private burst(freq: number, dur: number, vol: number, type: BiquadFilterType = 'lowpass', q = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.6 + Math.random() * 0.8;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  crash(impact: number) {
    const v = Math.min(1, impact / 18);
    this.burst(900, 0.5, 0.6 * v + 0.15, 'lowpass');
    this.burst(2500, 0.25, 0.25 * v, 'bandpass', 1.5);
    const ctx = this.ctx; if (!ctx) return;
    const o = ctx.createOscillator(); o.type = 'sine'; const g = ctx.createGain(); const t = ctx.currentTime;
    o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    g.gain.setValueAtTime(0.6 * v + 0.1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.4);
  }
  bov() { this.burst(3500, 0.35, 0.12, 'highpass'); }
  shift() { this.burst(500, 0.08, 0.06); }
  pop() { this.burst(300, 0.1, 0.12); }
  thunder(delay: number) {
    setTimeout(() => { this.burst(120, 2.8, 0.9, 'lowpass'); this.burst(300, 1.5, 0.3, 'lowpass'); }, delay * 1000);
  }
  beep(f = 880, d = 0.12, vol = 0.12) {
    const ctx = this.ctx; if (!ctx) return;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + 0.02);
  }
  cash() { this.beep(1046, 0.1, 0.1); setTimeout(() => this.beep(1568, 0.18, 0.1), 90); }
}
