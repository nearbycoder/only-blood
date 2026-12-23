// Proves that generated bodies can be finished: a bot climbs each one, in parallel.
//   node tools/climb.mjs [seeds per body] [bodies, comma separated]
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

if (isMainThread) {
  const seeds = +(process.argv[2] ?? 60), bodies = (process.argv[3] ?? '0,1,3').split(',').map(Number);
  const jobs = bodies.flatMap((b) => Array.from({ length: seeds }, (_, i) => [i + 1, b]));
  const threads = Math.max(1, Math.min(8, availableParallelism() - 1)), start = performance.now();
  let done = 0, stuck = 0, falls = 0, time = 0;
  await Promise.all(Array.from({ length: threads }, (_, i) => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: jobs.filter((_, k) => k % threads === i) });
    w.on('message', (r) => { done++; falls += r.falls; time += r.time; if (!r.out) { stuck++; console.log(`stuck: seed ${r.seed}, body ${r.body}, at ${r.y} m`); } });
    w.on('error', reject); w.on('exit', resolve);
  })));
  console.log(`${done - stuck}/${done} bodies climbed; ${(falls / done).toFixed(2)} falls and ${(time / done).toFixed(0)} s of play on average; took ${((performance.now() - start) / 1000).toFixed(1)} s`);
  process.exit(stuck || done !== jobs.length ? 1 : 0);
} else {
  const e = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('../web/wasm/only_blood.wasm', import.meta.url))), {}).exports;
  e.__wasm_call_ctors?.();
  const p = e.blood_alloc(256, 16) >>> 0;
  for (const [seed, body] of workerData) {
    const h = e.ob_new(seed, body); e.ob_mode(h, 1, 0);
    let s, f = 0, best = 0, since = 0, here = 0;
    for (; f < 60000; f++) {
      e.ob_tick(h, 1 / 60, 0, 0, 4); if (f % 6) continue;
      e.ob_state(h, p, 64); s = new Float32Array(e.memory.buffer, p, 64);
      if (s[7] === 4) break;
      if (s[19] > best) { best = s[19]; since = f; here = s[16]; }
      if (f - since > 3600 || s[16] - here > 12) break;
    }
    parentPort.postMessage({ seed, body, out: s[7] === 4, y: Math.round(s[1]), falls: s[16], time: f / 60 });
    e.ob_drop(h);
  }
}
