// The title is not a picture: it is the same thin-film solver as the walls of the body, run over
// the shapes of the letters. They fill with blood, overfill, and run. Drag through it.
import { Program, FULL, target, texture, free } from './gl.js';

const H = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D uH,uMask; uniform vec2 uPx; uniform float uT,uDt,uFill;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float n1(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
`;
const simFS = H + `uniform vec4 uPtr; uniform float uPr,uBase;
float inside(vec2 u){ vec2 d=uPx*.8; return smoothstep(.2,.8,.2*(texture(uMask,u).r+texture(uMask,u+d).r+texture(uMask,u-d).r+texture(uMask,u+vec2(d.x,-d.y)).r+texture(uMask,u-vec2(d.x,-d.y)).r)); }
// How easily the surface lets go at this column: most of an edge holds, a few places give way.
float flux(float h,vec2 u,float m){ float lip=mix(.10+.16*n1(vec2(u.x*170.,u.y*30.)),.03,m); float k=max(h-lip,0.); return min((.55+.9*n1(vec2(u.x*90.,3.)))*k*k*k*2.6/uPx.y*.55,.40*k/uDt); }
void main(){ vec2 X=vec2(uPx.x,0),Y=vec2(0,uPx.y); vec2 p=uv; vec2 d=(uv-uPtr.xy)*vec2(uPx.y/uPx.x,1.); float w=exp(-dot(d,d)/(uPr*uPr)); p-=uPtr.zw*w*.55;
 vec2 s=texture(uH,p).rg; float h=s.r, m=inside(uv), mu=inside(uv+Y); float up=texture(uH,p+Y).r,l=texture(uH,p-X).r,r=texture(uH,p+X).r,dn=texture(uH,p-Y).r;
 float gate=smoothstep(.60,.74,n1(vec2(uv.x*uPx.y/uPx.x*62.,7.))*.75+.25*n1(vec2(uv.x*uPx.y/uPx.x*150.,1.)))*mix(.0,1.,smoothstep(.10,.03,abs(uv.y-uBase)));
 float md=inside(uv-Y); float fin=flux(up,uv+Y,mu)*mix(1.,gate,clamp((mu-m)*1.6,0.,1.)), fout=flux(h,uv,m)*mix(1.,gate,clamp((m-md)*1.6,0.,1.));
 h+=(fin-fout)*uDt; float ml=inside(uv-X),mr=inside(uv+X); h+=((l-h)*(1.-abs(ml-m))+(r-h)*(1.-abs(mr-m))+.35*(up-h)*(1.-abs(mu-m))+.35*(dn-h)*(1.-abs(md-m)))*mix(.035,.16,m);
 // Letters are fed from inside, in time with a pulse.
 vec4 mk=texture(uMask,uv); float reveal=smoothstep(0.,.12,uFill*1.5-(1.-uv.y)-.25*n1(vec2(uv.x*60.,2.))); float beat=exp(-fract(uT*1.15)*5.); float want=m*(.24+.80*smoothstep(.45,1.,mk.g)+.05*beat)*reveal; h+=max(want-h,0.)*min(uDt*5.,1.)*m;
 if(m<.5&&uv.y>uBase+.012) h*=1.-min(uDt*9.,.5);
 h*=1.-uDt*mix(.16,.0,m)*(.4+.6*smoothstep(.3,.0,h)); s.g=max(s.g*(1.-uDt*.05),smoothstep(.02,.14,h)); o=vec4(clamp(h,0.,1.6),s.g,0,1); }`;
const drawFS = H + `uniform float uDim;
float H(vec2 u){ vec2 d=uPx*.9; return .28*texture(uH,u).r+.18*(texture(uH,u+d).r+texture(uH,u-d).r+texture(uH,u+vec2(d.x,-d.y)).r+texture(uH,u-vec2(d.x,-d.y)).r); }
void main(){ vec2 s=texture(uH,uv).rg; float h=H(uv); vec2 e=uPx*1.1; vec2 g=vec2(H(uv+vec2(e.x,0))-H(uv-vec2(e.x,0)),H(uv+vec2(0,e.y))-H(uv-vec2(0,e.y)));
 float a=smoothstep(.035,.11,h); vec3 n=normalize(vec3(-g*3.4,1.)); vec3 L=normalize(vec3(-.45,.75,.62)); vec3 c=mix(vec3(.74,.014,.022),vec3(.40,.004,.010),smoothstep(.15,1.1,h)); c*=.55+.75*max(dot(n,L),0.);
 vec3 r=reflect(vec3(0,0,-1),n); float sp=pow(max(dot(r,L),0.),46.)*1.1; float strip=smoothstep(.10,.0,abs(r.y-.42))*smoothstep(-.7,.2,-abs(r.x)+.1)*.34; float rim=pow(1.-n.z,2.)*.5; c+=vec3(1.,.86,.80)*sp+vec3(.95,.45,.40)*strip+vec3(.5,.02,.02)*rim;
 float st=s.g*(1.-a)*.34*(.6+.4*n1(uv/uPx*.25)); vec3 sc=vec3(.20,.008,.008); float A=max(a*.985,st); o=vec4(mix(sc,c,a)*A,A)*uDim; }`;

export class Title {
  /** @param {HTMLCanvasElement} canvas @param {{lines?: () => string[], font?: string, top?: number, box?: () => DOMRect}} opt */
  constructor(canvas, opt = {}) {
    this.c = canvas; this.opt = opt; this.t = 0; this.fill = 0; this.dim = 1; this.ptr = [0, 0, 0, 0]; this.pr = .035; this.on = true;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false }); if (!gl || !gl.getExtension('EXT_color_buffer_float')) { this.dead = true; return; }
    gl.getExtension('OES_texture_float_linear');
    this.sim = new Program(gl, FULL, simFS, 'title-sim'); this.draw = new Program(gl, FULL, drawFS, 'title'); this.vao = gl.createVertexArray();
    this.move = (e) => { const r = canvas.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = 1 - (e.clientY - r.top) / r.height; if (this.last) { this.ptr[2] += (x - this.last[0]); this.ptr[3] += (y - this.last[1]); } this.last = [x, y]; this.ptr[0] = x; this.ptr[1] = y; };
    addEventListener('pointermove', this.move, { passive: true });
  }
  async layout() {
    if (this.dead) return; const gl = this.gl, r = this.c.getBoundingClientRect(); if (r.width < 8 || r.height < 8) return;
    await document.fonts.load('200px "Six Caps"');
    const k = Math.min(1.25, Math.max(.6, 1500 / r.width)), w = this.w = Math.round(r.width * k), h = this.h = Math.round(r.height * k); this.c.width = w; this.c.height = h;
    const cv = new OffscreenCanvas(w, h), x = cv.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
    const b = this.opt.box?.() ?? r; this.base = 1 - (b.top + b.height - r.top) / r.height; const bx = (b.left - r.left) * k, by = (b.top - r.top) * k, bw = b.width * k, bh = b.height * k, L = this.opt.lines?.() ?? ['ONLY BLOOD'], lh = bh / L.length;
    L.forEach((s, i) => { x.font = `1000px "Six Caps"`; const m = x.measureText(s), cap = m.actualBoundingBoxAscent; const fs = lh * .97 / cap * 1000; x.font = `${fs}px "Six Caps"`; const tw = x.measureText(s).width; x.save(); x.translate(bx, by + lh * (i + 1) - lh * .015); x.scale(Math.min(this.opt.stretch ?? 1.5, bw / tw), 1); x.fillText(s, 0, 0); x.restore(); });
    // Blurred copy in green gives the letters a rounded body. Scaling down and up is the blur.
    const q = Math.max(6, Math.round(h * .017)), sm = new OffscreenCanvas(Math.ceil(w / q * 2), Math.ceil(h / q * 2)), sx = sm.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(cv, 0, 0, sm.width, sm.height); const bl = new OffscreenCanvas(w, h), bc = bl.getContext('2d'); bc.imageSmoothingQuality = 'high'; bc.drawImage(sm, 0, 0, w, h);
    const A = x.getImageData(0, 0, w, h).data, B = bc.getImageData(0, 0, w, h).data, D = new Uint8Array(w * h * 4); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const s = (j * w + i) * 4, d = ((h - 1 - j) * w + i) * 4; D[d] = A[s]; D[d + 1] = B[s]; D[d + 3] = 255; }
    free(gl, this.mask); this.hs?.forEach((t) => free(gl, t)); this.mask = texture(gl, w, h, 'rgba8', { data: D }); this.hs = [target(gl, w, h, 'rg16'), target(gl, w, h, 'rg16')];
    for (const t of this.hs) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  }
  frame(dt) {
    if (this.dead || !this.hs || !this.on) return; const gl = this.gl; dt = Math.min(dt, .034); this.t += dt; this.fill = Math.min(1.6, this.fill + dt * .75);
    gl.bindVertexArray(this.vao); gl.disable(gl.BLEND); gl.viewport(0, 0, this.w, this.h); const n = 3, ptr = [this.ptr[0], this.ptr[1], Math.max(-.06, Math.min(.06, this.ptr[2] / n)), Math.max(-.06, Math.min(.06, this.ptr[3] / n))];
    for (let i = 0; i < n; i++) { const [a, b] = this.hs; gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb); this.sim.use({ uH: a, uMask: this.mask, uPx: [1 / this.w, 1 / this.h], uT: this.t, uDt: dt / n, uFill: this.fill, uPtr: ptr, uPr: this.pr, uBase: this.base }); gl.drawArrays(gl.TRIANGLES, 0, 3); this.hs.reverse(); }
    this.ptr[2] = this.ptr[3] = 0; gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.draw.use({ uH: this.hs[0], uMask: this.mask, uPx: [1 / this.w, 1 / this.h], uDim: this.dim }); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
