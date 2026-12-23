// The host half of `core/abi.blood`: loads the Blood module and gives its exports friendly views.
// All game logic lives on the other side of this file.

export const KINDS = 28;
export const INST = 16;
export const VERT = 8;
export const SEA_N = 112;
export const SEA_W = 48;
export const HEIGHT = 548;
export const HEART_Y = 404;
export const WAVE = 150;

/** Order of the floats written by `ob_state`. */
const FIELDS = `x y z yaw vx vy vz mode grounded land stain modeT tide stress runT best falls fellFrom
zone step t phase hr ecg psa sys dia breath lv rv la ra pulse pulseNow art ven peri s1 s2 beats
axisX axisZ gore steps span air onBeat safe qa breathV carryX carryY carryZ body flip squash
nx ny nz histAcc`.split(/\s+/);

export const EV = {
  jump: 1, double: 2, land: 4, step: 8, vault: 16, bounce: 32, jet: 64, plunge: 128,
  splash: 256, rise: 512, escape: 1024, pulse: 2048, kick: 4096, crumble: 8192,
};

const modules = new Map();
export async function compile(url) {
  if (!modules.has(url)) {
    modules.set(url, (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
      return WebAssembly.compile(await res.arrayBuffer());
    })());
  }
  return modules.get(url);
}

export class Core {
  constructor(module) {
    const inst = new WebAssembly.Instance(module, {});
    this.e = inst.exports;
    this.e.__wasm_call_ctors?.();
    this.bufs = {};
  }
  /** A named, reusable buffer of `n` 32-bit slots in wasm memory. */
  buf(name, n) {
    let b = this.bufs[name];
    if (!b || b.n < n) {
      if (b) this.e.blood_free(b.p, b.n * 4);
      const p = this.e.blood_alloc(n * 4, 16) >>> 0;
      if (!p) throw new Error('Out of memory');
      b = this.bufs[name] = { p, n };
    }
    return b;
  }
  f32(b, n = b.n) { return new Float32Array(this.e.memory.buffer, b.p, n); }
  u32(b, n = b.n) { return new Uint32Array(this.e.memory.buffer, b.p, n); }

  open(seed, body) {
    if (this.h) this.e.ob_drop(this.h);
    this.h = this.e.ob_new(seed, body);
    this.s = {};
    this.state();
  }
  mode(gentle, bias) { this.e.ob_mode(this.h, gentle, bias); }
  tick(dt, x, z, buttons) { return this.e.ob_tick(this.h, dt, x, z, buttons); }
  state() {
    const b = this.buf('state', 64);
    this.e.ob_state(this.h, b.p, 64);
    const f = this.f32(b, 60);
    for (let i = 0; i < 60; i++) this.s[FIELDS[i]] = f[i];
    return this.s;
  }
  rig() { const b = this.buf('rig', 48); this.e.ob_rig(this.h, b.p, 48); return this.f32(b, 48); }
  ray(o, d, far, skin) { return this.e.ob_ray(this.h, o[0], o[1], o[2], d[0], d[1], d[2], far, skin); }
  parts(y, down, up) {
    const c = this.buf('counts', KINDS), o = this.buf('parts', INST * 2400);
    const n = this.e.ob_parts(this.h, y, down, up, c.p, KINDS, o.p, o.n);
    return { n, counts: this.u32(c, KINDS), data: this.f32(o, n * INST) };
  }
  sea() { const b = this.buf('sea', SEA_N * SEA_N); this.e.ob_sea(this.h, b.p, b.n); return this.f32(b, SEA_N * SEA_N); }
  watch(p) { this.e.ob_watch(this.h, p ? 1 : 0, p?.[0] ?? 0, p?.[1] ?? 0, p?.[2] ?? 0); }
  room(x, y, z) { return this.e.ob_room(this.h, x, y, z); }
  seaHit(x, z, r, v) { this.e.ob_sea_hit(this.h, x, z, r, v); }
  pulses() { const b = this.buf('pulse', 128); this.e.ob_pulse(this.h, b.p, 128); return this.f32(b, 128); }
  splashes() { const b = this.buf('splash', 256); const n = this.e.ob_splashes(this.h, b.p, 256); return this.f32(b, n * 4).slice(); }
  bleeders(y, reach) { const b = this.buf('bleed', 8 * 28); const n = this.e.ob_bleeders(this.h, y, reach, b.p, b.n); return this.f32(b, n * 8).slice(); }
  path() { const b = this.buf('path', 4 * 700); const n = this.e.ob_path(this.h, b.p, b.n); return this.f32(b, n * 4).slice(); }

  #read(nv) {
    const ni = this.e.ob_mesh_indices(this.h);
    const v = this.buf('mv', Math.max(1, nv * VERT)), i = this.buf('mi', Math.max(1, ni));
    this.e.ob_mesh_read(this.h, v.p, nv * VERT, i.p, ni);
    return { v: this.f32(v, nv * VERT), i: this.u32(i, ni) };
  }
  mesh(kind, lod = 0) { return this.#read(this.e.ob_mesh(this.h, kind, lod)); }
  axisPhase() { return this.e.ob_axis_phase(this.h); }
  wall(y, step, rows, sides) { return this.#read(this.e.ob_wall(this.h, y, step, rows, sides)); }
  vessel(k, step, sides) { return this.#read(this.e.ob_vessel(this.h, k, step, sides)); }
  tissue(size) {
    const b = this.buf('tissue', size * size);
    this.e.ob_tissue(size, b.p, size * size * 4);
    return new Uint8Array(this.e.memory.buffer, b.p, size * size * 4);
  }
}
