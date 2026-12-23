// Heads-up display, menus and the text between. It reads the simulation and never drives it.
import { EV, HEIGHT } from './core.js';
import { nameOf, parseSeed, randomSeed, dailySeed } from './game.js';

export const ZONES = [
  ['Calx', 'the heel'], ['Crus', 'the shin'], ['Genu', 'the knee'], ['Femur', 'the thigh'], ['Intestina', 'the gut'],
  ['Viscera', 'stomach, liver, kidneys'], ['Pulmones', 'the lungs'], ['Cor', 'the heart'], ['Fauces', 'the throat'], ['Cerebrum', 'the brain'],
];
const KEY = 'only-blood';
const DEF = { quality: 'auto', sensitivity: 1, volume: .8, invert: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, practice: false, best: 0, falls: 0, escapes: 0, fastest: 0, seen: false };
export function loadSettings() { let s = {}; try { s = JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch {} return { ...DEF, ...s }; }
export function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }
/** Height in centimetres of a 180 cm body: the only scale that means anything in here. */
export const cm = (y) => Math.max(0, y) / HEIGHT * 180;
const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/** Half outline of a standing figure, in cm: distance from the midline, height from the crown. */
const HALF = [[0, 0], [5, 1], [8, 6], [8.6, 12], [7.4, 18], [5.6, 23], [6, 27], [10, 30], [18, 33], [22.4, 38], [24, 47], [26.4, 60], [28.6, 72], [30.6, 84], [32.6, 92], [31.6, 99], [28.6, 98], [26.8, 88], [23.8, 76], [21.2, 63], [18.6, 50], [16.8, 58], [15.2, 68], [16.4, 80], [18.6, 90], [18.4, 104], [16.2, 119], [13.4, 129], [14, 140], [12.4, 153], [9.6, 168], [11.4, 175], [13, 179.4], [4.4, 180], [4, 173], [4.6, 163], [4.4, 150], [3.6, 137], [4.6, 127], [3.6, 111], [1.1, 95]];
export function figurePath() {
  const p = [...HALF, ...HALF.slice(1).reverse().map(([x, y]) => [-x, y])], n = p.length; let d = `M${p[0]}`;
  for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], e = p[(i + 2) % n], k = 1 / 6; d += `C${(b[0] + (c[0] - a[0]) * k).toFixed(1)} ${(b[1] + (c[1] - a[1]) * k).toFixed(1)} ${(c[0] - (e[0] - b[0]) * k).toFixed(1)} ${(c[1] - (e[1] - b[1]) * k).toFixed(1)} ${c[0]} ${c[1]}`; }
  return d + 'Z';
}
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const KEYS = { keys: [['W A S D', 'move'], ['Space', 'jump, and again in the air'], ['Shift', 'sprint'], ['Mouse', 'look']], pad: [['Left stick', 'move'], ['A', 'jump, and again in the air'], ['X', 'sprint'], ['Right stick', 'look']], touch: [['Left thumb', 'move'], ['Right thumb', 'look'], ['Button', 'jump, and again in the air']] };

const lost = (m) => { const v = cm(Math.max(0, m)).toFixed(1); return v === '0.0' ? v : `−${v}`; };
export class UI {
  constructor(game, root, opt = {}) {
    this.g = game; this.opt = opt; this.set = game.set; const path = figurePath();
    this.el = h(`<div class="ui" data-screen="none">
      <div class="hud" aria-hidden="true">
        <div class="figure"><svg viewBox="-36 -4 72 188"><defs><clipPath id="fig"><path d="${path}"/></clipPath></defs><path class="skin" d="${path}"/><g clip-path="url(#fig)"><path class="tide" d=""/></g><path class="line" d="${path}"/><line class="best" x1="-34" x2="-20"/><g class="you"><line x1="-34" x2="34"/><circle r="2.3"/></g></svg></div>
        <div class="height"><b>0.0</b><span>cm</span></div>
        <div class="run"><span class="time">0:00</span><span class="falls"></span></div>
        <div class="vitals"><canvas width="440" height="104"></canvas><dl><div><dt>HR</dt><dd class="hr">80</dd></div><div><dt>BP</dt><dd class="bp">120/80</dd></div></dl></div>
      </div>
      <div class="card" aria-live="polite"><i></i><span></span></div>
      <div class="fell" aria-hidden="true"><b></b><span></span></div>
      <div class="hint" aria-live="polite"></div>
      <button class="jump" aria-label="Jump"></button><button class="hold" aria-label="Pause"><i></i><i></i></button><div class="stick"><i></i></div>
      <div class="panel menu"><nav>
        <button data-do="play" class="big">Climb</button>
        <p class="body">Body <button data-do="seed" class="seed" title="Type a blood type and four digits"></button></p>
        <button data-do="another">Another body</button><button data-do="daily">Today’s body</button><button data-do="settings">Settings</button><a href="${opt.home ?? '../'}">About</a></nav><p class="record"></p></div>
      <div class="panel pause"><nav><h2>Held</h2><button data-do="resume" class="big">Keep climbing</button><button data-do="settings">Settings</button><button data-do="restart">Start this body again</button><button data-do="leave">Leave</button></nav><dl class="keys"></dl></div>
      <div class="panel settings"><form><h2>Settings</h2>
        <label>Picture<select name="quality"><option value="auto">Automatic</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label>
        <label>Look speed<input type="range" name="sensitivity" min=".3" max="2.5" step=".05"></label><label>Volume<input type="range" name="volume" min="0" max="1" step=".02"></label>
        <label class="tick"><input type="checkbox" name="invert">Invert vertical look</label><label class="tick"><input type="checkbox" name="calm">Less shake and flashing</label>
        <label class="tick"><input type="checkbox" name="practice">Practice: falls return you to your last hold, and the blood stays down. Escapes do not count.</label>
        <button type="button" data-do="back" class="big">Done</button></form></div>
      <div class="panel out"><h2>You got out.</h2><p class="sub"></p><dl></dl><nav><button data-do="next" class="big">Next body</button><button data-do="leave">Stop here</button></nav></div>
    </div>`);
    root.append(this.el); const $ = (s) => this.el.querySelector(s);
    this.n = { b: $('.height b'), time: $('.time'), falls: $('.falls'), hr: $('.hr'), bp: $('.bp'), you: $('.you'), best: $('.best'), tide: $('.tide'), card: $('.card'), hint: $('.hint'), fell: $('.fell'), seed: $('.seed'), stick: $('.stick'), jump: $('.jump') };
    this.ecg = $('canvas').getContext('2d'); this.tr = new Float32Array(220); this.ti = 0; this.te = 0; this.zone = -1; this.txt = {}; this.seed = opt.seed ?? randomSeed(); this.body = 0; this.hints = [];
    this.el.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) this[`do_${b.dataset.do}`]?.(); });
    const f = $('form'); this.form = f; for (const k of ['quality', 'sensitivity', 'volume', 'invert', 'calm', 'practice']) { const i = f.elements[k]; if (i.type === 'checkbox') i.checked = this.set[k]; else i.value = this.set[k]; i.addEventListener('input', () => { this.set[k] = i.type === 'checkbox' ? i.checked : i.type === 'range' ? +i.value : i.value; save(this.set); this.opt.onSettings?.(); }); }
    const J = this.n.jump, set = (v) => (e) => { e.preventDefault(); game.input.tJump = v; }; J.addEventListener('touchstart', set(true), { passive: false }); J.addEventListener('touchend', set(false)); J.addEventListener('touchcancel', set(false)); $('.hold').addEventListener('click', () => this.pause());
    game.input.onPause = () => this.pause(); game.onEvent = (ev, s) => this.event(ev, s); game.onFrame = (s, dt) => this.frame(s, dt);
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.screen === 'settings') this.do_back(); else if (e.code === 'Escape' && this.screen === 'pause' && !e.repeat && performance.now() - this.pausedAt > 250) this.do_resume(); });
    this.name();
  }
  name() { this.n.seed.textContent = nameOf(this.seed); }
  show(s) { this.screen = s; this.el.dataset.screen = s; document.documentElement.dataset.screen = s; const p = this.el.querySelector(`.panel.${s} .big`); if (p && s !== 'menu') p.focus({ preventScroll: true }); }
  menu() { this.zone = -1; this.name(); const s = this.set; this.el.querySelector('.record').textContent = s.escapes ? `${s.escapes} ${s.escapes === 1 ? 'body' : 'bodies'} escaped, fastest ${clock(s.fastest)}` : s.best > 1 ? `Your best is ${cm(s.best).toFixed(1)} of 180 cm, in ${s.falls} ${s.falls === 1 ? 'fall' : 'falls'}` : ''; this.show('menu'); }
  start(body = 0) { this.body = body; this.zone = -1; this.fellT = 0; this.n.fell.classList.remove('on'); this.g.begin(this.seed, body); this.show('play'); this.runFalls = 0; this.outShown = false; this.hintT = 0; this.hints = this.set.seen ? [] : [...KEYS[this.g.input.device === 'pad' ? 'pad' : this.g.input.touch ? 'touch' : 'keys'].map(([a, b]) => `<kbd>${a}</kbd> ${b}`), 'Fall further than you can climb back and you go all the way down', 'Jump on the heartbeat to go higher', 'The blood is rising']; try { history.replaceState(null, '', `${this.opt.playUrl ?? location.pathname}?body=${encodeURIComponent(nameOf(this.seed).replace('−', '-').replace(' ', ''))}`); } catch {} }
  pause() { if (this.screen !== 'play') return; this.pausedAt = performance.now(); this.g.pause(true); this.el.querySelector('.keys').innerHTML = KEYS[this.g.input.device].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join(''); this.show('pause'); }
  do_play() { this.start(0); } do_resume() { this.show('play'); this.g.pause(false); this.g.applySettings(); } do_restart() { this.start(this.body); }
  do_another() { this.seed = randomSeed(); this.name(); this.opt.onSeed?.(this.seed); } do_daily() { this.seed = dailySeed(); this.name(); this.start(0); }
  do_seed() { const t = prompt('Blood type and four digits, like O- 4F2A', nameOf(this.seed).replace('−', '-')); const s = parseSeed(t); if (s !== null) { this.seed = s; this.name(); this.opt.onSeed?.(s); } }
  do_settings() { this.from = this.screen; this.show('settings'); } do_back() { this.g.applySettings(); this.show(this.from ?? 'menu'); }
  do_leave() { this.g.input.release(); this.g.input.active = false; this.g.audio.pause(true); this.opt.onLeave?.(); }
  do_next() { this.seed = (this.seed + 0x2F1B) & 0x7ffff; this.name(); this.start(this.body + 1); }

  put(k, v) { if (this.txt[k] !== v) { this.txt[k] = v; this.n[k].textContent = v; } }
  say(t, sub) { const c = this.n.card; c.children[0].textContent = t; c.children[1].textContent = sub; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); }
  event(ev, s) {
    if (this.g.mode !== 'play') return;
    if (ev & EV.plunge) { this.from0 = s.fellFrom || s.y; this.n.fell.classList.add('on'); this.n.fell.children[1].textContent = ''; }
    if (ev & EV.splash) { this.set.falls++; save(this.set); this.n.fell.children[0].textContent = lost(this.from0 ?? s.fellFrom); this.n.fell.children[1].textContent = 'cm, back to the heel'; }
    if (ev & EV.rise) { setTimeout(() => this.n.fell.classList.remove('on'), 900); this.zone = -1; }
  }
  frame(s, dt) {
    if (this.g.mode !== 'play') return;
    this.put('b', cm(s.y).toFixed(1)); this.put('time', clock(s.runT)); this.put('falls', s.falls ? `${s.falls} ${s.falls === 1 ? 'fall' : 'falls'}` : ''); this.put('hr', String(Math.round(s.hr))); this.put('bp', `${Math.round(s.sys)}/${Math.round(s.dia)}`);
    const Y = (y) => (180 - cm(y)).toFixed(2), t = this.g.r.time;
    this.n.you.setAttribute('transform', `translate(0 ${Y(s.y)})`); this.n.best.setAttribute('y1', Y(s.best)); this.n.best.setAttribute('y2', Y(s.best));
    const w = 180 - cm(Math.max(0, s.tide)) + .4; let d = `M-40 200L-40 ${w}`; for (let i = 0; i <= 8; i++) d += `L${-40 + i * 10} ${(w + .8 * Math.sin(i * 1.3 + t * 3)).toFixed(2)}`; this.n.tide.setAttribute('d', d + 'L40 200Z');
    if (s.mode === 2) this.put2(lost((this.from0 ?? s.fellFrom) - s.y));
    if (s.zone !== this.zone && s.mode < 2) { this.zone = s.zone; this.say(...ZONES[s.zone]); }
    if (s.best > this.set.best && !this.set.practice) { this.set.best = s.best; this.sv = (this.sv ?? 0) + dt; if (this.sv > 3) { this.sv = 0; save(this.set); } }
    this.#ecg(s, dt);
    if (this.hints.length) { this.hintT -= dt; if (this.hintT <= 0) { this.n.hint.innerHTML = this.hints.shift(); this.n.hint.classList.remove('on'); void this.n.hint.offsetWidth; this.n.hint.classList.add('on'); this.hintT = 4.2; if (!this.hints.length) { this.set.seen = true; save(this.set); } } }
    if (this.g.input.touch) { const p = this.g.input.pad, k = this.n.stick; k.classList.toggle('on', !!p.origin); if (p.origin) { k.style.transform = `translate(${p.origin[0]}px,${p.origin[1]}px)`; k.firstChild.style.transform = `translate(${p.pos[0] - p.origin[0]}px,${p.pos[1] - p.origin[1]}px)`; } }
    if (s.mode === 4 && s.modeT > 2.6 && !this.outShown) this.out(s);
  }
  put2(v) { this.n.fell.children[0].textContent = v; }
  out(s) {
    this.outShown = true; const P = this.set.practice, e = this.el.querySelector('.out'); if (!P) { this.set.escapes++; this.set.fastest = this.set.fastest ? Math.min(this.set.fastest, s.runT) : s.runT; save(this.set); }
    e.querySelector('.sub').textContent = P ? 'Now do it without the safety.' : this.body ? 'There is another one around this one.' : 'It was inside another one.'; e.querySelector('dl').innerHTML = [['Body', nameOf(this.seed)], ['Time', clock(s.runT)], ['Falls', s.falls]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    this.g.input.active = false; this.g.input.release(); this.show('out');
  }
  #ecg(s, dt) {
    this.te += dt; const N = this.tr.length; while (this.te > 1 / 75) { this.te -= 1 / 75; this.tr[this.ti] = s.ecg; this.ti = (this.ti + 1) % N; }
    const c = this.ecg, W = 440, H = 104; c.clearRect(0, 0, W, H); c.lineWidth = 2.5; c.lineJoin = 'round'; c.strokeStyle = '#efe4d2'; c.beginPath(); let pen = false;
    for (let i = 0; i < N; i++) { const gap = (i - this.ti + N) % N; if (gap < 10) { pen = false; continue; } const x = i / (N - 1) * W, y = H * .68 - this.tr[i] * H * .52; pen ? c.lineTo(x, y) : c.moveTo(x, y); pen = true; } c.stroke();
    const i = (this.ti + N - 1) % N; c.fillStyle = '#ff2a2a'; c.beginPath(); c.arc(i / (N - 1) * W, H * .68 - this.tr[i] * H * .52, 5, 0, 7); c.fill();
  }
}
