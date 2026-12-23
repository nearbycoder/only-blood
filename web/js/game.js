// Ties the Blood module, the renderer, the fluid thread, sound and input into one loop.
import { Core, compile, EV, HEIGHT, INST, KINDS } from './core.js';
import { Renderer } from './renderer.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { V } from './gl.js';

const WASM = new URL('../wasm/only_blood.wasm', import.meta.url).href;
export const TYPES = ['O−', 'O+', 'A−', 'A+', 'B−', 'B+', 'AB−', 'AB+'];
/** A body is a blood type and four hex digits; that is the whole seed. */
export const nameOf = (seed) => `${TYPES[(seed >>> 16) & 7]} ${(seed & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
export function parseSeed(t) {
  const m = /^\s*(AB|A|B|O)\s*([+\-−])?\s*([0-9a-f]{1,4})\s*$/i.exec(t ?? ''); if (!m) return null;
  return (TYPES.indexOf(m[1].toUpperCase() + (m[2] === '+' ? '+' : '−')) << 16) | parseInt(m[3], 16);
}
export const randomSeed = () => (Math.random() * 0x80000) | 0;
export function dailySeed() { const d = new Date(), s = d.getUTCFullYear() * 372 + d.getUTCMonth() * 31 + d.getUTCDate(); let h = Math.imul(s ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) & 0x7ffff; }

const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export class Game {
  constructor(canvas, settings) {
    this.canvas = canvas; this.set = settings;
    this.quality = settings.quality === 'auto' ? (matchMedia('(pointer: coarse)').matches ? 'medium' : 'high') : settings.quality;
    this.r = new Renderer(canvas, this.quality);
    this.audio = new Audio(); this.input = new Input(canvas);
    this.mode = 'idle'; // idle | tour | attract | play | paused
    this.cam = { pos: [0, 4, -6], dir: [0, 0, 1], fov: 1.15, yaw: 0, pitch: -.1, dist: 5.4, py: 0, shake: 0, kick: 0 };
    this.fx = { rush: 0, drown: 0, white: 0, fade: 1, hurt: 0, calm: settings.calm };
    this.fl = { ready: false, busy: false, acc: 0, splash: [], hits: null };
    this.tourY = 540; this.frameMs = 12; this.onEvent = () => {}; this.onFrame = () => {}; this.bleeders = new Float32Array(0);
    this.last = 0; this.stopped = false;
  }

  async load(onStep = () => {}) {
    const mod = await compile(WASM);
    this.core = new Core(mod); this.core.open(1, 0); onStep(.08);
    await this.r.loadShared(this.core, (p) => onStep(.08 + p * .8));
    this.worker = new Worker(new URL('./fluid-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data: m }) => {
      if (m.type === 'ready') { this.fl.ready = true; this.fl.busy = false; return; }
      this.fl.busy = false; this.fl.ms = m.ms;
      this.r.setDrops(m.drops, m.n); this.worker.postMessage({ type: 'recycle', drops: m.drops }, [m.drops.buffer]);
      if (this.core.h) for (let i = 0; i < m.hits.length; i += 3) this.core.seaHit(m.hits[i], m.hits[i + 1], .5, -Math.min(2.2, m.hits[i + 2] * .12));
    };
    this.worker.onerror = (e) => console.error('fluid worker:', e.message);
  }

  openBody(seed, body = 0) {
    this.seed = seed; this.body = body; this.core.open(seed, body); this.r.loadBody(this.core);
    this.fl.ready = false; this.fl.busy = true; this.r.setDrops(null, 0);
    this.worker.postMessage({ type: 'open', wasm: WASM, seed, body });
    const p = this.core.path(), s = this.core.state(); this.path = p;
    this.cam.yaw = Math.atan2(p[4] - s.x, p[5 + 1] - s.z); this.cam.pitch = .02; this.cam.py = s.y; this.cam.init = true;
    this.s = s;
  }
  applySettings() { this.core.mode(!!this.set.practice && this.mode !== 'attract', 0); this.fx.calm = this.set.calm; this.quality = this.set.quality === 'auto' ? this.auto ?? this.quality : this.set.quality; this.r.setQuality(this.quality); this.audio.setVolume(this.set.volume); }

  begin(seed, body = 0) { this.openBody(seed, body); this.mode = 'play'; this.applySettings(); this.input.clear(); this.input.active = true; this.audio.start(); this.audio.pause(false); this.fx.fade = 1; this.fx.white = 0; if (!this.input.touch) this.input.lock(); }
  attract(seed = randomSeed()) { this.openBody(seed, 0); this.mode = 'attract'; this.core.mode(true, .25); this.input.active = false; this.fx.fade = 1; this.attractT = 0; for (let i = 0; i < 900; i++) this.core.tick(1 / 60, 0, 0, 4); this.cam.py = this.core.state().y; }
  tour(seed) { this.openBody(seed, 0); this.mode = 'tour'; this.cam.ty = this.cam.oy = undefined; this.shots = null; this.fx.white = 0; this.input.release(); this.core.mode(true, .1); this.input.active = false; this.fx.fade = 1; }
  pause(on) { if (on && this.mode === 'play') { this.mode = 'paused'; this.input.active = false; this.input.release(); this.audio.pause(true); } else if (!on && this.mode === 'paused') { this.mode = 'play'; this.input.clear(); this.input.active = true; this.audio.start(); this.audio.pause(false); if (!this.input.touch) this.input.lock(); } }

  /** Pick a quality level by timing real frames, so nobody has to open the settings. */
  tune() {
    if (this.set.quality !== 'auto') return;
    const gl = this.r.gl, px = new Uint8Array(4), time = () => { const a = []; for (let i = 0; i < 6; i++) { const t = performance.now(); this.step(1 / 60); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); a.push(performance.now() - t); } return a.sort((x, y) => x - y)[2]; };
    this.step(1 / 60); let ms = time(); for (const q of ['medium', 'low']) { if (ms < 13) break; if (q === 'medium' && this.quality === 'medium') continue; this.quality = q; this.r.setQuality(q); this.step(1 / 60); ms = time(); }
    this.auto = this.quality;
  }

  run() { const loop = (t) => { if (this.stopped) return; requestAnimationFrame(loop); if (document.hidden) { this.last = t; return; } const dt = clamp((t - this.last) / 1000, .001, .05); this.last = t; this.step(dt); }; requestAnimationFrame((t) => { this.last = t; loop(t); }); }

  /** One frame. Also the deterministic hook used by the visual tests. */
  step(dt, draw = true) {
    if (!this.core?.h || this.mode === 'idle') return;
    this.#adapt(dt);
    let ev = 0;
    if (this.mode === 'play') {
      const i = this.input.read(dt), c = this.cam, k = this.set.sensitivity;
      c.yaw -= i.lx * k; c.pitch = clamp(c.pitch - i.ly * k * (this.set.invert ? -1 : 1), -1.35, 1.25);
      const f = [Math.sin(c.yaw), Math.cos(c.yaw)], x = f[0] * i.y - f[1] * i.x, z = f[1] * i.y + f[0] * i.x;
      ev = this.core.tick(dt, x, z, (i.jump ? 1 : 0) | (i.sprint ? 2 : 0) | (this.bot ? 4 : 0));
    } else if (this.mode === 'attract') ev = this.core.tick(dt, 0, 0, 4);
    else if (this.mode === 'tour') ev = this.core.tick(dt, 0, 0, 0);
    const s = this.s = this.core.state();
    if (this.mode === 'attract' && (s.mode === 4 || s.falls > 0)) { this.attract(); return; }
    const focus = this.mode === 'tour' ? this.#tourCam(dt) : this.#camera(dt, s, ev);
    this.#effects(dt, s, ev);
    const parts = this.core.parts(focus[1], 14, 18); this.bleeders = this.core.bleeders(focus[1], 30);
    this.#fluid(dt, s, focus, parts);
    let jets = 0; for (let i = 6; i < this.bleeders.length; i += 8) if (this.bleeders[i] > 10) jets++;
    if (this.mode !== 'paused') this.audio.update(s, this.mode === 'play' ? ev : 0, dt, { menu: this.mode !== 'play', jets });
    if (ev) this.onEvent(ev, s);
    if (draw) {
      this.r.resize(this.canvas.clientWidth, this.canvas.clientHeight, Math.min(devicePixelRatio || 1, this.quality === 'high' ? 1.5 : 1.25));
      const f = { core: this.core, s, cam: this.cam, dt: this.mode === 'paused' ? 0 : dt, fx: this.fx, bleeders: this.bleeders };
      if (this.mode === 'tour') Object.assign(f, { hideHero: true, focus: this.tourFocus, lamp: V.add(this.cam.pos, [.4, .5, 0]), lampDir: this.cam.dir });
      this.r.render(f);
    }
    this.onFrame(s, dt, ev);
  }

  /** Keep the frame rate by trading pixels, never simulation. */
  #adapt(dt) {
    this.frameMs = damp(this.frameMs, dt * 1000, 1.2, dt); this.adaptT = (this.adaptT ?? 0) + dt; if (this.adaptT < 1.2 || this.fixedScale) return; this.adaptT = 0;
    const r = this.r; if (this.frameMs > 19 && r.scale > .5) r.scale = Math.max(.5, r.scale - .1); else if (this.frameMs < 17.2 && r.scale < 1 && (this.good = (this.good ?? 0) + 1) > 4) { this.good = 0; r.scale = Math.min(1, r.scale + .05); }
    if (this.frameMs > 17.2) this.good = 0;
  }

  #camera(dt, s, ev) {
    const c = this.cam;
    if (this.mode === 'attract') { this.attractT += dt; const i = Math.max(0, s.step), n = Math.min(i + 2, s.steps - 1), p = this.path, want = Math.atan2(p[n * 4] - s.x, p[n * 4 + 2] - s.z) + .55 * Math.sin(this.attractT * .13); let d = want - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); c.yaw += d * (1 - Math.exp(-.9 * dt)); c.pitch = damp(c.pitch, .08 + .16 * Math.sin(this.attractT * .11), .8, dt); }
    // Follow height softly on the ground, tightly in a fall: steps glide, drops do not lag.
    const tight = s.grounded ? 11 : 17 + Math.max(0, -s.vy) * .9; c.py = c.init ? s.y : damp(c.py, s.y, tight, dt); c.py = clamp(c.py, s.y - 1.1, s.y + 1.1); c.init = false;
    const plunge = s.mode === 2 ? 1 : 0; c.pl = damp(c.pl ?? 0, plunge, plunge ? 2.6 : 5, dt);
    const pitch = c.pitch * (1 - c.pl) + (-1.05) * c.pl, spin = c.pl * Math.sin(this.r.time * .8) * .35, yaw = c.yaw + spin;
    c.dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const right = [-Math.cos(yaw), 0, Math.sin(yaw)], piv = [s.x + right[0] * .28, c.py + 1.62 + .25 * Math.max(0, -pitch), s.z + right[2] * .28];
    const want = (this.mode === 'attract' ? 7.2 : 5.2) + .8 * clamp(Math.hypot(s.vx, s.vz) / 9 - .5, 0, 1) - 1.6 * clamp(pitch, 0, 1) + 1.2 * c.pl; const back = V.mul(c.dir, -1);
    const hit = Math.max(1.0, this.core.ray(piv, back, want, .28)); c.dist = hit < c.dist ? damp(c.dist, hit, 26, dt) : damp(c.dist, hit, 4.2, dt);
    if (ev & EV.land) c.kick = Math.max(c.kick, clamp(s.land, 0, 1.4) * .16); if (ev & EV.splash) c.shake = 1; if (ev & EV.jet) c.shake = Math.max(c.shake, .35);
    c.kick = damp(c.kick, 0, 9, dt); c.shake = damp(c.shake, 0, 3, dt);
    const q = this.set.calm ? 0 : c.shake * .16 + c.pl * .05 + Math.max(0, s.pulseNow) * s.stress * .012, t = this.r.time;
    c.pos = V.add(V.add(piv, V.mul(back, c.dist)), [q * Math.sin(t * 47), q * Math.sin(t * 53 + 1) - c.kick, q * Math.sin(t * 41 + 2)]);
    const sp = Math.hypot(s.vx, s.vz); c.fov = damp(c.fov, 1.12 + .13 * clamp((sp - 5) / 5, 0, 1) + .10 * clamp((-s.vy - 6) / 14, 0, 1) + .28 * c.pl, 5, dt); c.up = [Math.sin(c.pl * .35 * Math.sin(t * .6)) * right[0], 1, Math.sin(c.pl * .35 * Math.sin(t * .6)) * right[2]];
    return [s.x, s.y, s.z];
  }

  /** Where the website's camera pauses: [camera height, height it looks at, preferred distance from the axis, turn that leaves room for the text]. */
  static STOPS = [[-4, -1, 7, 0], [9, 1, 8, .3], [66, 68, 12, .3], [118, 120, 13, -.3], [172, 174, 12, .3], [228, 231, 14, -.3], [292, 303, 16, .32], [350, 346, 17, -.25], [411, 405, 17.5, .3], [459, 455, 8.5, -.2], [506, 505.5, 7, .42], [531, 556, 3.5, 0]];
  #axis(y) { const K = this.r.axisK, w = clamp((y - 6) / 34, 0, 1) * clamp((558 - y) / 50, 0, 1), k = w * w * (3 - 2 * w); return [Math.sin(y * .023 + K) * 3.2 * k, Math.cos(y * .019 + K * 1.7) * 3 * k]; }
  /** Every body is different, so find a clear spot with a clear view at each stop. */
  #scout() {
    let from = 0; this.shots = Game.STOPS.map(([y, ty, want, turn]) => {
      const c = this.#axis(y), t = this.#axis(ty); let best = -1e9, out = null;
      for (let i = 0; i < 40; i++) for (const k of [1, .85, .7, .5]) {
        const a = i / 40 * Math.PI * 2, R = want * k, x = c[0] + Math.sin(a) * R, z = c[1] + Math.cos(a) * R, room = this.core.room(x, y, z); if (room < 1.1) continue;
        const d = V.norm([t[0] - x, ty - y, t[1] - z]); let f = Math.max(.6, room); while (f < 16) { const m = this.core.room(x + d[0] * f, y + d[1] * f, z + d[2] * f); if (m < .25) break; f += Math.max(.3, m); }
        const score = Math.min(room, 3) * 1.2 + Math.min(f, 12) * .5 - (1 - k) * 5 - Math.abs(Math.atan2(Math.sin(a - from), Math.cos(a - from))) * .5; if (score > best) { best = score; out = { y, ty, a, R, turn }; }
      }
      out ??= { y, ty, a: from, R: want * .6, turn }; out.a = from + Math.atan2(Math.sin(out.a - from), Math.cos(out.a - from)); from = out.a; return out;
    });
  }

  /** The website's camera: a fall down the inside of the body, driven by scroll. */
  #tourCam(dt) {
    const c = this.cam; c.ty = c.ty === undefined ? this.tourY : damp(c.ty, this.tourY, 3.4, dt); const v = (c.ty - (c.oy ?? c.ty)) / dt; c.oy = c.ty; if (!this.shots) this.#scout();
    const y = c.ty, S = this.shots; let i = 0; while (i < S.length - 2 && y > S[i + 1].y) i++; const p = S[i], q = S[i + 1]; let t = clamp((y - p.y) / (q.y - p.y), 0, 1); t = t * t * (3 - 2 * t);
    const mix = (a, b) => a + (b - a) * t, T = this.r.time, a = mix(p.a, q.a) + .05 * Math.sin(T * .17), R = mix(p.R, q.R), ty = y + mix(p.ty - p.y, q.ty - q.y), ax = this.#axis(y), at = this.#axis(ty);
    c.pos = [ax[0] + Math.sin(a) * R, y + .12 * Math.sin(T * .5), ax[1] + Math.cos(a) * R]; const d = V.norm([at[0] - c.pos[0], ty - y, at[1] - c.pos[2]]), yaw = Math.atan2(d[0], d[2]) + (this.look?.[0] ?? 0) + (innerWidth > 760 ? mix(p.turn, q.turn) : 0), pp = clamp(Math.asin(d[1]) + (this.look?.[1] ?? 0) + clamp(v * .004, -.4, .15), -1.4, 1.35);
    c.dir = [Math.sin(yaw) * Math.cos(pp), Math.sin(pp), Math.cos(yaw) * Math.cos(pp)]; c.up = [0, 1, 0]; c.fov = 1.15 + .2 * clamp(Math.abs(v) / 120, 0, 1); this.fx.rush = damp(this.fx.rush, this.set.calm ? 0 : clamp(Math.abs(v) / 260, 0, .6), 6, dt);
    this.core.watch(c.pos); this.tourFocus = V.add(c.pos, V.mul(c.dir, 9)); return this.tourFocus;
  }

  #effects(dt, s, ev) {
    const x = this.fx, tour = this.mode === 'tour'; x.fade = damp(x.fade, 0, 2.2, dt);
    if (tour) { x.drown = clamp((s.tide + .5 - this.cam.pos[1]) / 1.2, 0, 1); x.hurt = 0; x.white = damp(x.white, 0, 3, dt); return; }
    x.rush = damp(x.rush, s.mode === 2 ? .9 : clamp((-s.vy - 13) / 22, 0, .5), 4, dt);
    x.drown = damp(x.drown, s.mode === 3 ? 1 : 0, s.mode === 3 ? 14 : 2.4, dt); if (x.drown < .004) x.drown = 0;
    x.white = damp(x.white, s.mode === 4 ? clamp(s.modeT / 2.2, 0, 1) : 0, 4, dt);
    const near = clamp(1 - (s.y - s.tide) / 5, 0, 1); x.hurt = damp(x.hurt, near, 4, dt);
    const L = (n, r, a, ...p) => this.r.splat(n, r, a, ...p);
    if (ev & EV.land && s.land > .5) L(3 + (s.land * 5 | 0), .010, .35, .5, .2, .45);
    if (ev & EV.jet) L(14, .018, .5, .5, .35, .5);
    if (ev & EV.splash) L(28, .05, .9, .5, .5, .55);
    if (ev & EV.rise) L(28, .045, 1.1, .5, .75, .5);
    if (s.mode < 2 && s.pulseNow > .6 && Math.random() < dt * 3 * s.gore) L(1, .009, .4);
    if (s.mode === 2 && Math.random() < dt * 14) L(1, .012, .5);
    if (this.mode === 'play') { if (ev & EV.land) this.input.rumble(s.land * .4, .2, 70); if (ev & EV.splash) this.input.rumble(1, 1, 500); if (s.s1 > 0 && s.stress > .3) this.input.rumble(.3 * s.stress, 0, 70); }
  }

  #fluid(dt, s, p, parts) {
    const f = this.fl; if (this.mode === 'paused' || !f.ready) return; f.acc += dt;
    const sp = this.core.splashes(); for (const v of sp) if (f.splash.length < 64) f.splash.push(v);
    if (f.busy) return;
    const near = []; let at = 0;
    for (let k = 0; k < KINDS; k++) for (let i = 0; i < parts.counts[k]; i++, at += INST) { if (k === 26) continue; const d = parts.data, e = Math.hypot(d[at] - p[0], (d[at + 1] - p[1]) * .8, d[at + 2] - p[2]); if (e < 17) near.push([e, at, k]); }
    near.sort((a, b) => a[0] - b[0]); const n = Math.min(60, near.length), rows = new Float32Array(n * 17);
    for (let i = 0; i < n; i++) { rows.set(parts.data.subarray(near[i][1], near[i][1] + 16), i * 17); rows[i * 17 + 16] = near[i][2]; }
    const v = this.mode === 'tour' ? [0, 0, 0] : [s.vx, s.vy, s.vz]; f.busy = true;
    this.worker.postMessage({ type: 'step', dt: Math.min(f.acc, .034), s: [...p, ...v, s.tide], rows, bleeders: this.bleeders, splashes: new Float32Array(f.splash) }, [rows.buffer]); f.acc = 0; f.splash = [];
  }
  destroy() { this.stopped = true; this.worker?.terminate(); }
}
