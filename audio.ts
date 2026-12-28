/**
 * Fully synthesised audio: engine, tyres, wind, impacts.
 * No audio assets are shipped, everything is generated with WebAudio.
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volumes = { master: 0.8, engine: 0.85, sfx: 0.8 };
  private started = false;

  get ready() {
    return this.started && this.ctx?.state === "running";
  }

  async start() {
    if (this.started) {
      if (this.ctx?.state === "suspended") await this.ctx.resume();
      return;
    }
    type WindowWithWebkit = Window & { webkitAudioContext?: typeof AudioContext };
    const AC = window.AudioContext ?? (window as WindowWithWebkit).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.volumes.master;
    master.connect(ctx.destination);
    this.master = master;

    // noise buffer used by tyres, wind and impacts
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;

    // --- engine
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 700;
    filter.Q.value = 1.1;
    const oscA = ctx.createOscillator();
    oscA.type = "sawtooth";
    oscA.frequency.value = 60;
    const oscB = ctx.createOscillator();
    oscB.type = "square";
    oscB.frequency.value = 30;
    const sub = ctx.createOscillator();
    sub.type = "triangle";
    sub.frequency.value = 45;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    oscA.connect(filter);
    oscB.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(engineGain);
    engineGain.connect(master);
    oscA.start();
    oscB.start();
    sub.start();
    this.engineGain = engineGain;
    this.engineFilter = filter;
    this.oscA = oscA;
    this.oscB = oscB;
    this.subOsc = sub;

    // --- tyre screech
    const scr = ctx.createBufferSource();
    scr.buffer = buf;
    scr.loop = true;
    const sf = ctx.createBiquadFilter();
    sf.type = "bandpass";
    sf.frequency.value = 1500;
    sf.Q.value = 1.4;
    const sg = ctx.createGain();
    sg.gain.value = 0;
    scr.connect(sf);
    sf.connect(sg);
    sg.connect(master);
    scr.start();
    this.screechGain = sg;
    this.screechFilter = sf;

    // --- wind
    const wind = ctx.createBufferSource();
    wind.buffer = buf;
    wind.loop = true;
    const wf = ctx.createBiquadFilter();
    wf.type = "lowpass";
    wf.frequency.value = 420;
    const wg = ctx.createGain();
    wg.gain.value = 0;
    wind.connect(wf);
    wf.connect(wg);
    wg.connect(master);
    wind.start();
    this.windGain = wg;

    this.started = true;
    if (ctx.state === "suspended") await ctx.resume();
  }

  setVolumes(v: { master: number; engine: number; sfx: number }) {
    this.volumes = v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(v.master, this.ctx.currentTime, 0.05);
    }
  }

  suspend() {
    if (this.ctx?.state === "running") void this.ctx.suspend();
  }

  resume() {
    if (this.ctx?.state === "suspended") void this.ctx.resume();
  }

  /** rpm 0..1, throttle 0..1, speedRatio 0..1 */
  updateEngine(rpmRatio: number, throttle: number, speedRatio: number, baseFreq: number, growl: number) {
    const ctx = this.ctx;
    if (!ctx || !this.started) return;
    const now = ctx.currentTime;
    const ratio = Math.max(0, Math.min(1.2, rpmRatio));
    const f = baseFreq * (0.55 + ratio * 1.9);
    this.oscA?.frequency.setTargetAtTime(f, now, 0.04);
    this.oscB?.frequency.setTargetAtTime(f * 0.5, now, 0.04);
    this.subOsc?.frequency.setTargetAtTime(f * 0.35, now, 0.04);
    this.engineFilter?.frequency.setTargetAtTime(380 + ratio * 2400, now, 0.06);
    const gain = (0.05 + throttle * 0.14 + speedRatio * 0.05) * (0.6 + growl * 0.6) * this.volumes.engine;
    this.engineGain?.gain.setTargetAtTime(gain, now, 0.08);
  }

  idle() {
    const ctx = this.ctx;
    if (!ctx || !this.started) return;
    this.engineGain?.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    this.screechGain?.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    this.windGain?.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
  }

  updateTyres(slip: number, speed: number) {
    const ctx = this.ctx;
    if (!ctx || !this.started) return;
    const now = ctx.currentTime;
    const g = Math.max(0, Math.min(1, slip)) * 0.22 * this.volumes.sfx;
    this.screechGain?.gain.setTargetAtTime(g, now, 0.06);
    this.screechFilter?.frequency.setTargetAtTime(1100 + slip * 900, now, 0.1);
    this.windGain?.gain.setTargetAtTime(
      Math.min(0.12, speed / 70) * this.volumes.sfx,
      now,
      0.15,
    );
  }

  /** impact strength 0..1 */
  playImpact(strength: number, kind: "car" | "wall" = "wall") {
    const ctx = this.ctx;
    if (!ctx || !this.started || !this.noiseBuffer) return;
    const now = ctx.currentTime;
    const s = Math.max(0.05, Math.min(1, strength));
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = kind === "car" ? 900 : 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.35 * s * this.volumes.sfx, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18 + s * 0.3);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master!);
    src.start(now);
    src.stop(now + 0.6);

    const thump = ctx.createOscillator();
    thump.type = "sine";
    thump.frequency.setValueAtTime(110, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.22);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.28 * s * this.volumes.sfx, now);
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    thump.connect(tg);
    tg.connect(this.master!);
    thump.start(now);
    thump.stop(now + 0.35);
  }

  playChime(up = true) {
    const ctx = this.ctx;
    if (!ctx || !this.started) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(up ? 520 : 700, now);
    osc.frequency.exponentialRampToValueAtTime(up ? 900 : 380, now + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18 * this.volumes.sfx, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    osc.connect(g);
    g.connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.55);
  }

  dispose() {
    try {
      void this.ctx?.close();
    } catch {
      /* ignore */
    }
    this.started = false;
    this.ctx = null;
  }
}
