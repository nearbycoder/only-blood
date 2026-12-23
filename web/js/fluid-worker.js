// Runs the Blood particle fluid on its own thread with its own copy of the module.
import { Core, compile } from './core.js';

let core, h, busy = false, out = null;

onmessage = async ({ data: m }) => {
  if (m.type === 'open') {
    core ??= new Core(await compile(m.wasm));
    if (h) core.e.ob_fluid_drop(h);
    h = core.e.ob_fluid_new(m.seed, m.body);
    postMessage({ type: 'ready' });
    return;
  }
  if (m.type === 'recycle') { out = m.drops; return; }
  if (m.type !== 'step' || !h || busy) return;
  busy = true;
  const put = (name, a) => { const b = core.buf(name, Math.max(16, a.length)); core.f32(b, a.length).set(a); return b.p; };
  const s = m.s, t0 = performance.now();
  const r = put('rows', m.rows), b = put('bl', m.bleeders), k = put('sp', m.splashes);
  const n = core.e.ob_fluid_step(h, m.dt, s[0], s[1], s[2], s[3], s[4], s[5], s[6], r, m.rows.length, b, m.bleeders.length, k, m.splashes.length);
  const o = core.buf('out', 8 * 7200);
  core.e.ob_fluid_read(h, o.p, o.n);
  const hb = core.buf('hits', 96);
  const hits = core.e.ob_fluid_hits(h, hb.p, 96);
  const drops = out && out.length ? out : new Float32Array(8 * 7200);
  out = null;
  drops.set(core.f32(o, n * 8));
  postMessage({ type: 'drops', n, drops, hits: core.f32(hb, hits * 3).slice(), ms: performance.now() - t0 }, [drops.buffer]);
  busy = false;
};
