// Small WebGL2 helpers: programs with cached uniforms, textures, targets, matrices.

export function context(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('This game needs WebGL 2.');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This game needs float render targets (EXT_color_buffer_float).');
  gl.getExtension('OES_texture_float_linear');
  gl.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  return gl;
}

export class Program {
  constructor(gl, vs, fs, name = '') {
    this.gl = gl;
    const p = this.p = gl.createProgram();
    const add = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; };
    this.s = [add(gl.VERTEX_SHADER, vs), add(gl.FRAGMENT_SHADER, fs)];
    this.name = name;
    gl.linkProgram(p);
    this.u = {}; this.units = {}; this.ready = false;
  }
  /** Linking is checked lazily so the driver can compile every program in parallel. */
  finish() {
    const gl = this.gl, p = this.p;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(`${this.name}: ${this.s.map((s) => gl.getShaderInfoLog(s)).join('\n')}\n${gl.getProgramInfoLog(p)}`);
    }
    let unit = 0;
    gl.useProgram(p);
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const a = gl.getActiveUniform(p, i), name = a.name.replace('[0]', ''), loc = gl.getUniformLocation(p, a.name);
      this.u[name] = { loc, type: a.type, size: a.size };
      if (a.type === gl.SAMPLER_2D || a.type === gl.SAMPLER_2D_SHADOW) { this.units[name] = unit; gl.uniform1i(loc, unit++); }
    }
    this.ready = true;
  }
  use(vals) { if (!this.ready) this.finish(); this.gl.useProgram(this.p); if (vals) this.set(vals); return this; }
  set(vals) {
    const gl = this.gl;
    for (const k in vals) {
      const u = this.u[k]; if (!u) continue;
      const v = vals[k];
      switch (u.type) {
        case gl.FLOAT: v.length === undefined ? gl.uniform1f(u.loc, v) : gl.uniform1fv(u.loc, v); break;
        case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
        default: gl.activeTexture(gl.TEXTURE0 + this.units[k]); gl.bindTexture(gl.TEXTURE_2D, v.tex ?? v);
      }
    }
    return this;
  }
}

export const FULL = `#version 300 es
out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;

export function texture(gl, w, h, fmt, opt = {}) {
  const F = { rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE], rgba16: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT], rg16: [gl.RG16F, gl.RG, gl.HALF_FLOAT], r16: [gl.R16F, gl.RED, gl.HALF_FLOAT],
    r11: [gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT], r32: [gl.R32F, gl.RED, gl.FLOAT], rg32: [gl.RG32F, gl.RG, gl.FLOAT], r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE], depth: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT] }[fmt];
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, F[0], w, h, 0, F[1], F[2], opt.data ?? null);
  const near = opt.nearest || fmt === 'depth';
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, opt.mips ? gl.LINEAR_MIPMAP_LINEAR : near ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, opt.wrapS ?? opt.wrap ?? gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, opt.wrapT ?? opt.wrap ?? gl.CLAMP_TO_EDGE);
  if (opt.compare) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  if (opt.mips) { gl.generateMipmap(gl.TEXTURE_2D); if (gl.aniso) gl.texParameterf(gl.TEXTURE_2D, gl.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
  return { tex, w, h, F };
}

export function target(gl, w, h, fmt, opt = {}) {
  const t = texture(gl, w, h, fmt, opt);
  t.fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
  if (fmt === 'depth') {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t.tex, 0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  } else {
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    if (opt.depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, opt.depth.tex, 0);
    if (opt.depthBuffer) {
      t.rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, t.rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.rb);
    }
  }
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`Framebuffer ${fmt} incomplete: 0x${st.toString(16)}`);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return t;
}
export function free(gl, t) { if (!t) return; gl.deleteTexture(t.tex); if (t.fb) gl.deleteFramebuffer(t.fb); if (t.rb) gl.deleteRenderbuffer(t.rb); }

// Column-major 4x4 matrices.
export const M = {
  persp(fov, a, n, f) { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
  ortho(r, n, f) { return new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]); },
  look(e, d, up) {
    const z = V.norm([-d[0], -d[1], -d[2]]), x = V.norm(V.cross(up, z)), y = V.cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -V.dot(x, e), -V.dot(y, e), -V.dot(z, e), 1]);
  },
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
};
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  mix: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
