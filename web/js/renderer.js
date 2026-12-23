// WebGL2 renderer. Everything on screen comes out of the Blood module: meshes, textures, poses,
// pressures and particles. This file only decides how light treats them.
import { KINDS, INST, SEA_N, HEIGHT } from './core.js';
import { context, Program, FULL, texture, target, free, M, V } from './gl.js';
import * as S from './shaders.js';

const NEAR = 0.12, FAR = 160;
const MAX_INST = 2400;
const SHADOW_R = 15;

/** Light and air per zone: fog below, fog above, key light, density. Linear values. */
const LOOK = [
  { lo: [.050, .010, .005], hi: [0.170, 0.065, 0.028], key: [2.85, 1.80, 1.05], d: .017 }, // foot: tallow and heel
  { lo: [.040, .004, .004], hi: [0.160, 0.025, 0.015], key: [2.85, 1.43, 0.99], d: .018 }, // shin: red muscle
  { lo: [.026, .010, .014], hi: [0.115, 0.055, 0.060], key: [2.42, 2.05, 1.98], d: .018 }, // knee: cold synovia
  { lo: [.036, .003, .004], hi: [0.155, 0.018, 0.014], key: [3.10, 1.36, 0.99], d: .019 }, // thigh
  { lo: [.052, .010, .008], hi: [0.210, 0.075, 0.050], key: [2.98, 1.80, 1.24], d: .019 }, // gut
  { lo: [.034, .009, .003], hi: [0.160, 0.060, 0.018], key: [2.91, 1.86, 0.87], d: .019 }, // viscera: bile light
  { lo: [.060, .013, .015], hi: [0.280, 0.100, 0.090], key: [3.22, 2.17, 1.86], d: .017 }, // lungs: air
  { lo: [.055, .002, .002], hi: [0.260, 0.015, 0.009], key: [3.84, 1.30, 0.81], d: .020 }, // heart
  { lo: [.034, .006, .012], hi: [0.200, 0.055, 0.070], key: [2.91, 1.80, 1.80], d: .021 }, // throat
  { lo: [.028, .005, .026], hi: [0.180, 0.065, 0.150], key: [3.04, 2.11, 2.60], d: .017 }, // brain
];
const BASES = [0, 42, 100, 142, 204, 262, 316, 372, 434, 486, 548];

export const QUALITY = {
  low: { scale: .62, film: [768, 384], shadow: 1024, vol: false, ao: false, lod: .55, drops: .5 },
  medium: { scale: .85, film: [1024, 512], shadow: 1536, vol: true, ao: true, lod: .8, drops: .75 },
  high: { scale: 1, film: [2048, 1024], shadow: 2048, vol: true, ao: true, lod: 1, drops: 1 },
};

export class Renderer {
  constructor(canvas, quality = 'high') {
    this.canvas = canvas;
    const gl = this.gl = context(canvas);
    this.q = QUALITY[quality];
    const P = (n, v, f) => (this[n] = new Program(gl, v, f, n));
    P('pPart', S.partVS, S.tissueFS); P('pWall', S.wallVS, S.tissueFS); P('pVessel', S.vesselVS, S.vesselFS);
    P('pShadow', S.depthVS, S.depthFS); P('pCap', S.capVS, S.depthFS); P('pHero', S.heroVS, S.heroFS); P('pSea', S.seaVS, S.seaFS);
    P('pDepth', S.dropVS, S.dropDepthFS); P('pThick', S.dropVS, S.dropThickFS); P('pBlur', FULL, S.dropBlurFS); P('pShade', FULL, S.dropShadeFS);
    P('pFilm', FULL, S.filmFS); P('pGrad', FULL, S.gradFS); P('pAO', FULL, S.aoFS); P('pAOB', FULL, S.aoBlurFS); P('pVol', FULL, S.volFS);
    P('pComp', FULL, S.composeFS); P('pDown', FULL, S.downFS); P('pUp', FULL, S.upFS); P('pFinal', FULL, S.finalFS); P('pFxaa', FULL, S.fxaaFS); P('pMote', S.moteVS, S.moteFS);
    this.empty = gl.createVertexArray();
    this.inst = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_INST * INST * 4, gl.DYNAMIC_DRAW);
    this.instShadow = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instShadow);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_INST * INST * 4, gl.DYNAMIC_DRAW);
    this.packed = new Float32Array(MAX_INST * INST);
    this.scale = 1; this.time = 0; this.lensSrc = []; this.prevFilmY = null;
    this.heart = [0, 0, 0, 0]; this.vol = [[1e9, -1e9], [1e9, -1e9], [1e9, -1e9], [1e9, -1e9]];
    this.drops = { n: 0, lag: 0 };
    this.stats = { tris: 0, draws: 0 };
    this.#seaGrid(); this.#capsule(); this.#dropBuffers();
    this.shadow = target(gl, this.q.shadow, this.q.shadow, 'depth', { compare: true });
    this.pulseTex = texture(gl, 128, 1, 'r32', { data: new Float32Array(128), nearest: false });
    this.seaTex = texture(gl, SEA_N, SEA_N, 'r32', { data: new Float32Array(SEA_N * SEA_N) });
    const f = this.q.film, wrap = { wrapS: gl.REPEAT, wrapT: gl.REPEAT };
    this.film = [target(gl, f[0], f[1], 'r16', wrap), target(gl, f[0], f[1], 'r16', wrap)];
    this.lens = [target(gl, 512, 288, 'r16'), target(gl, 512, 288, 'r16')];
    for (const t of [...this.film, ...this.lens]) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
  }

  setQuality(name) {
    const gl = this.gl, q = QUALITY[name];
    if (q === this.q) return;
    this.q = q;
    free(gl, this.shadow); this.film.forEach((t) => free(gl, t));
    this.shadow = target(gl, q.shadow, q.shadow, 'depth', { compare: true });
    const wrap = { wrapS: gl.REPEAT, wrapT: gl.REPEAT };
    this.film = [target(gl, q.film[0], q.film[1], 'r16', wrap), target(gl, q.film[0], q.film[1], 'r16', wrap)];
    this.prevFilmY = null; this.w = 0;
  }

  // ---- Geometry ---------------------------------------------------------------------------------
  #vao({ v, i }) {
    const gl = this.gl, vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    const small = v.length / 8 < 65535;
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, small ? new Uint16Array(i) : i, gl.STATIC_DRAW);
    for (const [loc, n, off] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 32, off); }
    gl.bindVertexArray(null);
    return { vao, vb, ib, n: i.length, type: small ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT };
  }
  #seaGrid() {
    const gl = this.gl, N = 150, v = new Float32Array((N + 1) * (N + 1) * 2), ix = new Uint16Array(N * N * 6);
    let k = 0;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { v[k++] = i / N * 2 - 1; v[k++] = j / N * 2 - 1; }
    k = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; ix.set([a, c, b, b, c, d], k); k += 6; }
    this.seaVao = gl.createVertexArray(); gl.bindVertexArray(this.seaVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    this.seaN = ix.length; gl.bindVertexArray(null);
  }
  /** A unit sphere that the vertex shader stretches into limbs, for the climber's shadow. */
  #capsule() {
    const gl = this.gl, v = [], ix = [], A = 8, B = 10;
    for (let j = 0; j <= A; j++) for (let i = 0; i <= B; i++) { const a = j / A * Math.PI, b = i / B * Math.PI * 2; v.push(Math.sin(a) * Math.cos(b), Math.cos(a) + (j <= A / 2 ? 1e-4 : -1e-4), Math.sin(a) * Math.sin(b)); }
    for (let j = 0; j < A; j++) for (let i = 0; i < B; i++) { const a = j * (B + 1) + i; ix.push(a, a + 1, a + B + 1, a + 1, a + B + 2, a + B + 1); }
    this.capVao = gl.createVertexArray(); gl.bindVertexArray(this.capVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
    this.capN = ix.length; gl.bindVertexArray(null);
  }
  #dropBuffers() {
    const gl = this.gl;
    this.dropBuf = gl.createBuffer(); this.dropVao = gl.createVertexArray();
    gl.bindVertexArray(this.dropVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.dropBuf); gl.bufferData(gl.ARRAY_BUFFER, 7200 * 32, gl.DYNAMIC_DRAW);
    for (const [loc, off] of [[0, 0], [1, 16]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off); gl.vertexAttribDivisor(loc, 1); }
    gl.bindVertexArray(null);
  }

  /** Anatomy meshes and tissue textures are the same for every body: build once. Yields for progress. */
  async loadShared(core, onStep = () => {}) {
    const gl = this.gl;
    const raw = core.tissue(512);
    this.tissue = texture(gl, 512, 512, 'rgba8', { data: raw, wrap: gl.REPEAT, mips: true });
    this.grads = [0, 1].map((b) => {
      const t = target(gl, 512, 512, 'rgba8', { wrap: gl.REPEAT });
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, 512, 512);
      this.#full(this.pGrad.use({ uT: this.tissue, uB: b }));
      gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (gl.aniso) gl.texParameterf(gl.TEXTURE_2D, gl.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      return t;
    });
    this.meshes = [];
    for (let k = 0; k < KINDS; k++) {
      const lods = [];
      for (let l = 0; l < 3; l++) {
        const m = core.mesh(k, l);
        if (l === 0) { const e = [0, 0, 0]; for (let i = 0; i < m.v.length; i += 8) for (let c = 0; c < 3; c++) e[c] = Math.max(e[c], Math.abs(m.v[i + c])); lods.ext = e; }
        lods.push(this.#vao(m));
      }
      this.meshes.push(lods);
      onStep((k + 1) / KINDS);
      await new Promise((r) => setTimeout(r));
    }
  }

  /** Cavity and vessels of one body. */
  loadBody(core) {
    const gl = this.gl;
    for (const b of [...(this.walls ?? []), ...(this.vessels ?? [])]) { gl.deleteVertexArray(b.vao); gl.deleteBuffer(b.vb); gl.deleteBuffer(b.ib); }
    this.walls = [];
    for (let y = -30; y < HEIGHT + 22; y += 12) { const b = this.#vao(core.wall(y, .5, 24, 192)); b.y = y; this.walls.push(b); }
    this.vessels = [];
    for (let k = 0; k < 8; k++) this.vessels.push(this.#vao(core.vessel(k, .6, 14)));
    this.axisK = core.axisPhase(); this.prevFilmY = null;
    this.rowsPerVessel = 0;
  }

  // ---- Targets ----------------------------------------------------------------------------------
  resize(cssW, cssH, dpr) {
    const W = Math.max(2, Math.round(cssW * dpr)), H = Math.max(2, Math.round(cssH * dpr));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    const w = Math.max(320, Math.round(W * this.q.scale * this.scale / 8) * 8), h = Math.max(180, Math.round(H * this.q.scale * this.scale / 8) * 8);
    if (w === this.w && h === this.h) return;
    const gl = this.gl;
    for (const t of this.targets ?? []) free(gl, t);
    this.w = w; this.h = h;
    const half = (n) => Math.max(2, n >> 1), q4 = (n) => Math.max(2, n >> 2), T = [];
    const mk = (...a) => { const t = target(gl, ...a); T.push(t); return t; };
    this.depth = texture(gl, w, h, 'depth'); T.push(this.depth);
    this.sceneA = mk(w, h, 'rgba16', { depth: this.depth });
    this.sceneB = mk(w, h, 'rgba16', { depth: this.depth });
    this.ao = [mk(half(w), half(h), 'rg16'), mk(half(w), half(h), 'rg16')];
    this.volT = mk(q4(w), q4(h), 'r11');
    const dw = Math.round(w * this.q.drops), dh = Math.round(h * this.q.drops);
    this.dz = [mk(dw, dh, 'r32', { nearest: true, depthBuffer: true }), mk(dw, dh, 'r32', { nearest: true })];
    this.thick = mk(half(dw), half(dh), 'r16');
    this.bloom = [];
    for (let i = 0, a = half(w), b = half(h); i < 6 && b > 6; i++, a = half(a), b = half(b)) this.bloom.push(mk(a, b, 'r11'));
    this.ldr = mk(w, h, 'rgba8');
    this.targets = T;
  }

  #full(p) { this.gl.bindVertexArray(this.empty); this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); return p; }
  #to(t) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height); }

  // ---- Per-frame inputs ---------------------------------------------------------------------------
  setDrops(a, n) { const gl = this.gl; this.drops.n = n; this.drops.lag = 0; if (!n) return; gl.bindBuffer(gl.ARRAY_BUFFER, this.dropBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, a, 0, n * 8); }
  /** Splash the camera: `n` droplets of radius ~r. */
  splat(n, r, amount, cx = .5, cy = .5, spread = .5) {
    for (let i = 0; i < n; i++) this.lensSrc.push([cx + (Math.random() - .5) * 2 * spread, cy + (Math.random() - .5) * 2 * spread, r * (.35 + Math.random() ** 3 * 1.4), amount * (.5 + Math.random())]);
  }

  #look(y) {
    let z = 0; for (let i = 1; i < 10; i++) if (y >= BASES[i]) z = i;
    const t = z < 9 ? Math.min(1, Math.max(0, (y - BASES[z + 1] + 16) / 20)) : 0, a = LOOK[z], b = LOOK[Math.min(9, z + 1)], s = t * t * (3 - 2 * t);
    return { lo: V.mix(a.lo, b.lo, s), hi: V.mix(a.hi, b.hi, s), key: V.mix(a.key, b.key, s), d: a.d + (b.d - a.d) * s };
  }

  #cull(parts, vp, cam, frac) {
    // Frustum planes from the matrix rows; instances are sorted into three levels of detail.
    const pl = []; for (const [r, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, -1]]) { const p = [0, 1, 2, 3].map((c) => vp[c * 4 + 3] + s * vp[c * 4 + r]); const l = Math.hypot(p[0], p[1], p[2]); pl.push(p.map((x) => x / l)); }
    const d = parts.data, out = this.packed, batches = []; let at = 0, src = 0;
    for (let k = 0; k < KINDS; k++) {
      const n = parts.counts[k], e = this.meshes[k].ext, bins = [[], [], []];
      for (let i = 0; i < n; i++, src += INST) {
        const x = d[src], y = d[src + 1], z = d[src + 2];
        const sx = Math.hypot(d[src + 4], d[src + 5], d[src + 6]) * e[0], sy = Math.hypot(d[src + 8], d[src + 9], d[src + 10]) * e[1], sz = Math.hypot(d[src + 12], d[src + 13], d[src + 14]) * e[2];
        const R = Math.hypot(sx, sy, sz) * 1.12; if (R < .01) continue;
        let vis = true; for (const p of pl) if (p[0] * x + p[1] * y + p[2] * z + p[3] < -R) { vis = false; break; }
        if (!vis) continue;
        const dist = Math.max(.5, Math.hypot(x - cam[0], y - cam[1], z - cam[2]) - R), size = R / dist * frac;
        bins[size > .42 ? 0 : size > .11 ? 1 : 2].push(src);
      }
      for (let l = 0; l < 3; l++) { if (!bins[l].length) continue; if (at + bins[l].length > MAX_INST) break; batches.push([k, l, at, bins[l].length]); for (const s of bins[l]) { out.set(d.subarray(s, s + INST), at * INST); at++; } }
    }
    return { batches, n: at };
  }
  #drawBatches(prog, batches, buf, shadow) {
    const gl = this.gl;
    for (const [k, l, first, n] of batches) {
      const m = this.meshes[k][l];
      gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let a = 0; a < 4; a++) { gl.enableVertexAttribArray(3 + a); gl.vertexAttribPointer(3 + a, 4, gl.FLOAT, false, INST * 4, first * INST * 4 + a * 16); gl.vertexAttribDivisor(3 + a, 1); }
      prog.set({ uKind: k });
      gl.drawElementsInstanced(gl.TRIANGLES, m.n, m.type, 0, n);
      this.stats.tris += m.n / 3 * n; this.stats.draws++;
    }
  }

  /** `f`: { core, s: state, cam: {pos, dir, fov}, dt, fx } */
  render(f) {
    const gl = this.gl, { core, s, cam, fx } = f, dt = Math.min(f.dt, .05);
    this.time += dt; this.stats.tris = this.stats.draws = 0;
    const w = this.w, h = this.h, aspect = w / h, tan = Math.tan(cam.fov / 2), T = [tan * aspect, tan];
    const Vw = M.look(cam.pos, cam.dir, cam.up ?? [0, 1, 0]), Pm = M.persp(cam.fov, aspect, NEAR, FAR), VP = M.mul(Pm, Vw);
    const IV = new Float32Array([Vw[0], Vw[4], Vw[8], 0, Vw[1], Vw[5], Vw[9], 0, Vw[2], Vw[6], Vw[10], 0, cam.pos[0], cam.pos[1], cam.pos[2], 1]);
    const L = this.#look(cam.pos[1]), crown = Math.max(0, Math.min(1, (cam.pos[1] - 470) / 80));
    const key = V.mul(L.key, 1 + crown * .35), kd = V.norm([.30 + .10 * Math.sin(cam.pos[1] * .02), 1, .22 + .10 * Math.cos(cam.pos[1] * .017)]);
    // Chamber volumes to contraction 0..1.
    ['lv', 'rv', 'la', 'ra'].forEach((c, i) => { const v = s[c], r = this.vol[i]; r[0] = Math.min(r[0] + (v - r[0]) * .002, v); r[1] = Math.max(r[1] + (v - r[1]) * .002, v); this.heart[i] = r[1] - r[0] > 5 ? (r[1] - v) / (r[1] - r[0]) : 0; });

    gl.bindTexture(gl.TEXTURE_2D, this.pulseTex.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 128, 1, gl.RED, gl.FLOAT, core.pulses());
    const seaNear = cam.pos[1] - s.tide < 90;
    if (seaNear) { gl.bindTexture(gl.TEXTURE_2D, this.seaTex.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SEA_N, SEA_N, gl.RED, gl.FLOAT, core.sea()); }

    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    this.#films(f, dt);

    // Shadow map: an overhead light that follows the climber.
    const rig = core.rig().slice(), focus = f.focus ?? [s.x, s.y + 1, s.z], le = V.add(focus, V.mul(kd, 30));
    const SV = M.look(le, V.mul(kd, -1), [0, 0, 1]);
    // Snap to texels so shadow edges do not crawl.
    const tx = SHADOW_R * 2 / this.q.shadow, SM0 = SV; SM0[12] = Math.round(SM0[12] / tx) * tx; SM0[13] = Math.round(SM0[13] / tx) * tx;
    const SM = M.mul(M.ortho(SHADOW_R, 1, 62), SM0);
    const parts = core.parts(cam.pos[1], f.down ?? 46, f.up ?? 64), frac = this.q.lod / tan * .75;
    const sh = this.#cullShadow(parts, SM);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instShadow); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.packed, 0, sh.n * INST);
    this.#to(this.shadow); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
    const anim = { uTime: this.time, uPeri: s.peri, uHeart: this.heart, uPulseNow: s.pulseNow };
    this.#drawBatches(this.pShadow.use({ uVP: SM, ...anim }), sh.batches, this.instShadow, true);
    if (!f.hideHero) this.#limbs(rig, SM);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    const J = (i) => [rig[i * 3], rig[i * 3 + 1], rig[i * 3 + 2]];
    const fwd = [Math.sin(s.yaw), 0, Math.cos(s.yaw)], head = J(3), nod = V.sub(head, J(2));
    let lamp = V.add(head, V.add(V.mul(fwd, .22), [0, .12, 0])), ld = V.norm(V.add(V.mix(fwd, V.norm(cam.dir), .55), [nod[0] * .5, .06, nod[2] * .5]));
    if (f.lamp) { lamp = f.lamp; ld = f.lampDir; }
    const common = { uCam: cam.pos, uTime: this.time, uPulseNow: s.pulseNow, uStress: s.stress, uGore: .12 + .88 * Math.max(0, Math.min(1.03, cam.pos[1] / HEIGHT)) ** .8 + .35 * s.body, uKeyDir: kd, uKeyCol: key, uFogLo: L.lo, uFogHi: L.hi, uFogD: L.d * (f.fog ?? 1),
      uLamp: lamp, uLampDir: ld, uTide: s.tide, uCrown: crown, uPulse: this.pulseTex, uShadow: this.shadow, uShadowM: SM, uAxisK: this.axisK };

    // Opaque.
    const { batches, n } = this.#cull(parts, VP, cam.pos, frac);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.packed, 0, n * INST);
    this.#to(this.sceneA); const fc = L.lo; gl.clearColor(fc[0], fc[1], fc[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const tex = { uTissue: this.tissue, uGradA: this.grads[0], uGradB: this.grads[1], uFilm: this.film[0] };
    if (!f.hideHero) this.#hero(rig, s, fwd, VP, common);
    gl.enable(gl.CULL_FACE);
    this.#drawBatches(this.pPart.use({ ...common, ...anim, ...tex, uVP: VP, uFeet: [s.x, s.y, s.z] }), batches, this.inst);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.CULL_FACE);
    this.pVessel.use({ ...common, uVP: VP, uTissue: this.tissue });
    for (let k = 0; k < 8; k++) {
      const v = this.vessels[k], idx = v.type === gl.UNSIGNED_SHORT ? 2 : 4, rows = Math.round(v.n / (14 * 6)), y0 = -12, st = (HEIGHT + 18) / rows;
      const a = Math.max(0, Math.floor((cam.pos[1] - 60 - y0) / st)), b = Math.min(rows, Math.ceil((cam.pos[1] + 80 - y0) / st)); if (b <= a) continue;
      this.pVessel.set({ uArt: k % 2 ? 0 : 1, uTravel: k % 2 ? s.ven : s.art });
      gl.bindVertexArray(v.vao); gl.drawElements(gl.TRIANGLES, (b - a) * 84, v.type, a * 84 * idx); this.stats.draws++; this.stats.tris += (b - a) * 28;
    }
    gl.disable(gl.CULL_FACE);
    this.pWall.use({ ...common, ...tex, uVP: VP, uKind: 100, uHeart: this.heart, uBreath: s.breath, uFeet: [s.x, s.y, s.z] });
    for (const b of this.walls) { if (b.y > cam.pos[1] + 84 || b.y + 12 < cam.pos[1] - 60) continue; gl.bindVertexArray(b.vao); gl.drawElements(gl.TRIANGLES, b.n, b.type, 0); this.stats.draws++; this.stats.tris += b.n / 3; }
    if (seaNear) { this.pSea.use({ ...common, uVP: VP, uSea: this.seaTex, uTissue: this.tissue }); gl.bindVertexArray(this.seaVao); gl.drawElements(gl.TRIANGLES, this.seaN, gl.UNSIGNED_SHORT, 0); }

    // Occlusion and light shafts.
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    const NF = [NEAR, FAR];
    if (this.q.ao) {
      this.#to(this.ao[0]); this.#full(this.pAO.use({ uDepth: this.depth, uTan: T, uNF: NF, uRes: [this.ao[0].w, this.ao[0].h] }));
      this.#to(this.ao[1]); this.#full(this.pAOB.use({ uA: this.ao[0], uDir: [1 / this.ao[0].w, 0] }));
      this.#to(this.ao[0]); this.#full(this.pAOB.use({ uA: this.ao[1], uDir: [0, 1 / this.ao[0].h] }));
    } else { this.#to(this.ao[0]); gl.clearColor(1, 1, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    if (this.q.vol) { this.#to(this.volT); this.#full(this.pVol.use({ ...common, uDepth: this.depth, uTan: T, uNF: NF, uIV: IV })); }
    else { this.#to(this.volT); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    this.#to(this.sceneB); this.#full(this.pComp.use({ uScene: this.sceneA, uAO: this.ao[0], uVol: this.volT }));

    let out = this.sceneB;
    if (this.drops.n && !f.noDrops) { this.#fluid(common, Vw, Pm, IV, T, NF, dt); out = this.sceneA; }

    // Drifting platelets and droplets.
    this.#to(out); gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.pMote.use({ uVP: VP, uCam: cam.pos, uTime: this.time, uPxH: h / tan * .5, uRise: 0, uKeyCol: key }); gl.bindVertexArray(this.empty); gl.drawArrays(gl.POINTS, 0, 900);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

    // Bloom, grade, antialias.
    let src = out;
    for (let i = 0; i < this.bloom.length; i++) { this.#to(this.bloom[i]); this.#full(this.pDown.use({ uT: src, uPx: [1 / src.w, 1 / src.h], uFirst: i ? 0 : 1 })); src = this.bloom[i]; }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloom.length - 1; i > 0; i--) { const t = this.bloom[i]; this.#to(this.bloom[i - 1]); this.#full(this.pUp.use({ uT: t, uPx: [1 / t.w, 1 / t.h] })); }
    gl.disable(gl.BLEND);
    this.#to(this.ldr);
    this.#full(this.pFinal.use({ uScene: out, uBloom: this.bloom[0], uLens: this.lens[0], uTime: this.time % 100, uPulseNow: fx.calm ? 0 : s.pulseNow, uStress: s.stress, uRush: fx.rush ?? 0, uFade: fx.fade ?? 0, uWhite: fx.white ?? 0,
      uDrown: fx.drown ?? 0, uHurt: fx.hurt ?? 0, uAspect: aspect, uRes: [w, h], uTint: fx.tint ?? [1, 1, 1] }));
    this.#to(null); this.#full(this.pFxaa.use({ uT: this.ldr, uPx: [1 / w, 1 / h] }));
    gl.depthMask(true);
  }

  #cullShadow(parts, SM) {
    const d = parts.data, out = this.packed, batches = []; let at = 0, src = 0;
    for (let k = 0; k < KINDS; k++) {
      const n = parts.counts[k], e = this.meshes[k].ext, first = at;
      for (let i = 0; i < n; i++, src += INST) {
        const x = d[src], y = d[src + 1], z = d[src + 2];
        const R = Math.hypot(Math.hypot(d[src + 4], d[src + 5], d[src + 6]) * e[0], Math.hypot(d[src + 8], d[src + 9], d[src + 10]) * e[1], Math.hypot(d[src + 12], d[src + 13], d[src + 14]) * e[2]) / SHADOW_R;
        if (R > 1.4 || R < .0008) continue; // organs the size of the light itself would black out the shaft
        const X = SM[0] * x + SM[4] * y + SM[8] * z + SM[12], Y = SM[1] * x + SM[5] * y + SM[9] * z + SM[13], Z = SM[2] * x + SM[6] * y + SM[10] * z + SM[14];
        if (Math.abs(X) > 1 + R || Math.abs(Y) > 1 + R || Z < -1 || Z > 1.1 || at >= MAX_INST) continue;
        out.set(d.subarray(src, src + INST), at * INST); at++;
      }
      if (at > first) batches.push([k, 2, first, at - first]);
    }
    return { batches, n: at };
  }

  #limbs(r, SM) {
    const gl = this.gl, A = new Float32Array(52), B = new Float32Array(52), J = (i) => [r[i * 3], r[i * 3 + 1], r[i * 3 + 2]];
    const c = [[0, 1, .14, .16], [4, 5, .09, .09], [3, 3, .17, .17], [4, 6, .066, .055], [5, 7, .066, .055], [6, 8, .055, .05], [7, 9, .055, .05], [10, 12, .09, .066], [11, 13, .09, .066], [12, 14, .066, .06], [13, 15, .066, .06], [1, 2, .1, .07], [10, 11, .1, .1]];
    c.forEach(([a, b, ra, rb], i) => { A.set([...J(a), ra], i * 4); B.set([...J(b), rb], i * 4); });
    this.pCap.use({ uVP: SM, uA: A, uB: B }); gl.bindVertexArray(this.capVao); gl.drawElementsInstanced(gl.TRIANGLES, this.capN, gl.UNSIGNED_SHORT, 0, 13);
  }
  #hero(rig, s, fwd, VP, common) {
    const mid = [0, 0, 0]; for (let i = 0; i < 16; i++) for (let c = 0; c < 3; c++) mid[c] += rig[i * 3 + c] / 16;
    this.pHero.use({ ...common, uVP: VP, uJ: rig, uMid: mid, uStain: s.stain, uFwd: fwd, uTissue: this.tissue });
    this.gl.bindVertexArray(this.empty); this.gl.drawArrays(this.gl.TRIANGLES, 0, 36);
  }

  /** Thin-film flow on the cavity wall, and on the lens. */
  #films(f, dt) {
    const gl = this.gl, y = f.cam.pos[1], g = (yy) => .12 + .88 * Math.max(0, yy / HEIGHT) ** .8 + .35 * f.s.body, B = f.bleeders, src = new Float32Array(112); let n = 0;
    for (let i = 0; i < B.length && n < 28; i += 8) {
      const by = B[i + 1], w = Math.max(0, Math.min(1, (by - 6) / 34)) * Math.max(0, Math.min(1, (558 - by) / 50));
      const ax = Math.sin(by * .023 + this.axisK) * 3.2 * w * w * (3 - 2 * w), az = Math.cos(by * .019 + this.axisK * 1.7) * 3 * w * w * (3 - 2 * w);
      if (B[i + 6] > 10) continue;
      src.set([((Math.atan2(B[i] - ax, B[i + 2] - az) / 6.2831853) + 1) % 1, by, B[i + 6], Math.max(0, B[i + 7])], n++ * 4);
    }
    const step = (pair, vals) => { this.#to(pair[1]); this.#full(this.pFilm.use({ uH: pair[0], uTissue: this.tissue, uTexel: [1 / pair[0].w, 1 / pair[0].h], ...vals })); pair.reverse(); };
    const wall = { uLens: 0, uCamY: y, uGoreLo: g(y - 20), uGoreHi: g(y + 20), uSrc: src, uN: n, uSpan: [110, 40], uDrain: .035 };
    if (this.prevFilmY === null) { step(this.film, { ...wall, uDt: .016, uPrevY: y + 1000 }); for (let i = 0; i < 60; i++) step(this.film, { ...wall, uDt: .012, uPrevY: y }); this.prevFilmY = y; }
    const subs = this.q.film[1] > 512 ? 2 : 1;
    for (let i = 0; i < subs; i++) { step(this.film, { ...wall, uDt: dt / subs, uPrevY: this.prevFilmY }); this.prevFilmY = y; }
    const ls = new Float32Array(112), ln = Math.min(28, this.lensSrc.length); for (let i = 0; i < ln; i++) ls.set(this.lensSrc[i], i * 4); this.lensSrc.splice(0, ln);
    step(this.lens, { uLens: 1, uDt: dt, uSrc: ls, uN: ln, uSpan: [this.w / this.h, 1], uDrain: .30, uCamY: 0, uPrevY: 0 });
  }

  /** Screen-space fluid: depth, narrow-range blur, thickness, then absorb and light. */
  #fluid(common, Vw, Pm, IV, T, NF, dt) {
    const gl = this.gl, [a, b] = this.dz, n = this.drops.n; this.drops.lag = Math.min(this.drops.lag + dt, .05);
    const u = { uV: Vw, uP: Pm, uR: .068, uLag: this.drops.lag, uDepth: this.depth, uNF: NF };
    gl.bindVertexArray(this.dropVao);
    this.#to(a); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.pDepth.use({ ...u, uRes: [a.w, a.h] }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    this.#to(this.thick); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    this.pThick.use({ ...u, uRes: [this.thick.w, this.thick.h] }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n); gl.disable(gl.BLEND);
    const px = a.h * .20 / T[1] * .5; let x = a, y = b;
    for (let i = 0; i < 2; i++) for (const d of [[1 / a.w, 0], [0, 1 / a.h]]) { this.#to(y); if (y === a) { gl.disable(gl.DEPTH_TEST); } this.#full(this.pBlur.use({ uZ: x, uDir: d, uPx: i ? px * .5 : px })); [x, y] = [y, x]; }
    this.#to(this.sceneA); this.#full(this.pShade.use({ ...common, uZ: x, uThick: this.thick, uScene: this.sceneB, uPx2: [1 / a.w, 1 / a.h], uTan: T, uIV: IV }));
  }
}
