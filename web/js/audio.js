// Everything you hear is synthesised, and all of it is driven by the simulation: the heart sounds
// fire when the simulated valves shut, the drone is the pressure, the wind is your fall.
import { EV } from './core.js';

export class Audio {
  constructor() { this.volume = .8; this.ctx = null; this.ph = 0; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const lim = C.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 8; lim.attack.value = .004; lim.release.value = .18;
    this.out = C.createGain(); this.out.gain.value = this.volume; this.out.connect(lim); lim.connect(C.destination);
    // A wet, short cavity: noise impulse with the highs damped out.
    const len = C.sampleRate * 2.4, ir = C.createBuffer(2, len, C.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let y = 0; for (let i = 0; i < len; i++) { const t = i / len; y += ((Math.random() * 2 - 1) - y) * (.5 - .44 * t); d[i] = y * (1 - t) ** 3.2; } }
    this.rev = C.createConvolver(); this.rev.buffer = ir; const rg = C.createGain(); rg.gain.value = .55; this.rev.connect(rg); rg.connect(this.out);
    const nb = this.noise = C.createBuffer(1, C.sampleRate * 3, C.sampleRate), nd = nb.getChannelData(0); let b = 0;
    for (let i = 0; i < nd.length; i++) { const w = Math.random() * 2 - 1; b = (b + .02 * w) / 1.02; nd[i] = w * .5 + b * 3; }
    // Drone: detuned low partials through a filter that opens with height and fear.
    this.lp = C.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 160; this.lp.Q.value = 3;
    this.dg = C.createGain(); this.dg.gain.value = 0; this.lp.connect(this.dg); this.dg.connect(this.out); this.dg.connect(this.rev);
    this.osc = [[36.7, 'sawtooth', .20], [36.95, 'sawtooth', .20], [55.1, 'triangle', .22], [73.6, 'sine', .20], [110.4, 'sawtooth', .035]].map(([f, t, g]) => { const o = C.createOscillator(), a = C.createGain(); o.type = t; o.frequency.value = f; a.gain.value = g; o.connect(a); a.connect(this.lp); o.start(); o.base = f; return o; });
    this.wind = this.#loop('bandpass', 420, .7); this.sea = this.#loop('lowpass', 170, 1.2); this.breath = this.#loop('bandpass', 700, 1.1); this.jet = this.#loop('highpass', 900, .5); this.flow = this.#loop('bandpass', 230, 2.2);
    this.rise = C.createOscillator(); this.rise.type = 'sawtooth'; this.riseG = C.createGain(); this.riseG.gain.value = 0; const rf = this.riseF = C.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 300; this.rise.connect(rf); rf.connect(this.riseG); this.riseG.connect(this.rev); this.riseG.connect(this.out); this.rise.start();
  }
  #loop(type, freq, q) { const C = this.ctx, s = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain(); s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.out); g.connect(this.rev); s.start(0, Math.random() * 2); return { f, g }; }
  setVolume(v) { this.volume = v; if (this.out) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, .03); }
  pause(on) { if (this.ctx) this.out.gain.setTargetAtTime(on ? this.volume * .12 : this.volume, this.ctx.currentTime, .12); }

  /** Pitch-swept thump. */
  thump(f0, f1, len, gain, wet = .3) { const C = this.ctx, t = C.currentTime, o = C.createOscillator(), g = C.createGain(), w = C.createGain(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len * .6); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .008); g.gain.exponentialRampToValueAtTime(.0008, t + len); w.gain.value = wet; o.connect(g); g.connect(this.out); g.connect(w); w.connect(this.rev); o.start(t); o.stop(t + len + .02); }
  /** Filtered noise burst: footfalls, splashes, tears. */
  burst(type, f0, f1, q, len, gain, wet = .3, delay = 0) { const C = this.ctx, t = C.currentTime + delay, s = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain(), w = C.createGain(); s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .006); g.gain.exponentialRampToValueAtTime(.0008, t + len); w.gain.value = wet; s.connect(f); f.connect(g); g.connect(this.out); g.connect(w); w.connect(this.rev); s.start(t, Math.random() * 2, len + .05); }
  /** A bubble closing: the click in every squelch. */
  bubble(f, gain, delay = 0) { const C = this.ctx, t = C.currentTime + delay, o = C.createOscillator(), g = C.createGain(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 2.3, t + .06); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0005, t + .07); o.connect(g); g.connect(this.out); g.connect(this.rev); o.start(t); o.stop(t + .08); }
  squelch(k, wet) { const r = Math.random(); this.burst('lowpass', 900 + 700 * r, 160, 5, .10 + .05 * r, .20 * k, .12); this.burst('bandpass', 1500 + 900 * r, 500, 3, .08, .10 * k * (.4 + wet), .1, .02); this.thump(110, 52, .10, .30 * k, .1); for (let i = 0; i < 1 + wet * 3; i++) this.bubble(280 + Math.random() * 620, .035 * k, .02 + Math.random() * .09); }

  update(s, ev, dt, ui) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, set = (p, v, k = .08) => p.setTargetAtTime(v, t, k), fear = s.stress;
    const near = Math.exp(-Math.abs(s.y - 404) / 70), hb = .30 + .42 * fear + .75 * near;
    if (s.s1 > 0) { this.thump(74, 34, .20, 1.0 * hb, .5); this.thump(148, 60, .09, .28 * hb, .3); this.burst('lowpass', 220, 70, 1, .13, .22 * hb, .4); }
    if (s.s2 > 0) { this.thump(98, 48, .12, .62 * hb, .45); this.burst('lowpass', 360, 110, 1, .07, .15 * hb, .3); }
    const wet = Math.min(1, s.gore), sp = Math.hypot(s.vx, s.vy, s.vz);
    if (ev & EV.step) this.squelch(.62, wet);
    if (ev & EV.land) this.squelch(.8 + s.land * .8, wet);
    if (ev & EV.jump) { this.burst('bandpass', 500, 1300, 1.4, .13, .13, .15); this.bubble(320, .05); }
    if (ev & (EV.double | EV.kick)) { this.burst('bandpass', 700, 2100, 1.1, .20, .20, .3); this.thump(180, 80, .12, .22, .2); }
    if (ev & EV.vault) this.squelch(.7, wet);
    if (ev & EV.bounce) { this.thump(62, 210, .24, .55, .4); this.burst('lowpass', 500, 1500, 3, .2, .18, .3); }
    if (ev & EV.jet) { this.burst('highpass', 500, 3800, .6, .9, .42, .6); this.thump(58, 30, .5, .9, .6); }
    if (ev & EV.pulse) [523.25, 783.99].forEach((f, i) => { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(.0001, t + i * .04); g.gain.linearRampToValueAtTime(.07, t + i * .04 + .01); g.gain.exponentialRampToValueAtTime(.0005, t + .7); o.connect(g); g.connect(this.rev); g.connect(this.out); o.start(t); o.stop(t + .75); });
    if (ev & EV.crumble) { this.burst('bandpass', 900, 200, 2, .4, .3, .4); for (let i = 0; i < 5; i++) this.burst('highpass', 1600, 700, 2, .05, .16, .2, Math.random() * .3); }
    if (ev & EV.plunge) { this.burst('bandpass', 2400, 200, .8, 1.6, .5, .9); this.thump(220, 26, 1.8, .8, .8); }
    if (ev & EV.splash) { this.burst('lowpass', 3600, 160, .7, 1.4, .95, .8); this.thump(80, 24, .8, 1.1, .6); for (let i = 0; i < 16; i++) this.bubble(130 + Math.random() * 520, .06, .1 + Math.random() * 1.1); }
    if (ev & EV.rise) this.burst('lowpass', 200, 1500, 1, .8, .3, .5);
    if (ev & EV.escape) { [261.6, 329.6, 392, 523.3, 659.3].forEach((f, i) => { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.12, t + 1.2 + i * .35); g.gain.exponentialRampToValueAtTime(.0005, t + 9); o.connect(g); g.connect(this.rev); g.connect(this.out); o.start(t); o.stop(t + 9.2); }); }
    const h = Math.max(0, s.y) / 548, deep = s.mode === 3 ? 1 : 0;
    set(this.dg.gain, (.10 + .05 * h + .07 * fear + .02 * Math.max(0, s.pulseNow)) * (ui.menu ? .7 : 1)); set(this.lp.frequency, deep ? 70 : 110 + 260 * h + 420 * fear + 90 * Math.max(0, s.pulseNow));
    for (const o of this.osc) set(o.frequency, o.base * (1 + .5 * h * (s.zone >= 6 ? .335 : 0) + .02 * fear), .6);
    set(this.wind.g.gain, Math.min(.5, Math.max(0, (sp - 9) * .018)) * (deep ? 0 : 1)); set(this.wind.f.frequency, 300 + sp * 26);
    const gap = Math.max(0, s.y - s.tide); set(this.sea.g.gain, .34 * Math.exp(-gap / 11) + .5 * deep); set(this.sea.f.frequency, 130 + 200 * Math.exp(-gap / 6) + 40 * Math.sin(t * .7));
    set(this.breath.g.gain, Math.abs(s.breathV) * (.008 + .02 * fear + .03 * Math.exp(-Math.abs(s.y - 344) / 32)), .1); set(this.breath.f.frequency, s.breathV > 0 ? 900 : 560);
    set(this.flow.g.gain, .03 + .10 * Math.max(0, s.pulse) * (.5 + near)); set(this.jet.g.gain, Math.min(.12, (ui.jets ?? 0) * .12 * Math.max(0, s.pulse)));
    const up = ui.menu || s.mode > 1 ? 0 : Math.max(0, 1 - gap / 9) * (s.tide > -1.2 ? 1 : 0); set(this.riseG.gain, up * .07, .3); set(this.rise.frequency, 44 + up * 40, .3); set(this.riseF.frequency, 160 + up * 700, .3);
  }
}
