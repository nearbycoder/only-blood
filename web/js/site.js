// The website is the body: scrolling drops a camera from the skull to the heel, and the climb
// starts exactly where the fall ends.
import { boot } from './boot.js';
import { Title } from './title.js';
import { figurePath, cm } from './ui.js';

const secs = [...document.querySelectorAll('section[data-y]')], depth = document.querySelector('.depth'), num = depth.querySelector('b'), you = depth.querySelector('.you'), root = document.documentElement;
for (const p of depth.querySelectorAll('path')) p.setAttribute('d', figurePath());
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

const { game, ui, load } = await boot({ home: '#', playUrl: 'play/', onLeave: () => { history.replaceState(null, '', location.pathname.replace(/play\/$/, '')); scrollTo(0, 0); game.tour(ui.seed); enter(); } });
const title = new Title(document.getElementById('title'), { box: () => { const w = innerWidth, h = innerHeight, m = Math.max(24, w * .06); return new DOMRect(m, h * .07, w - m * 2, w > h ? h * .60 : h * .52); }, stretch: 3.4, lines: () => innerWidth > innerHeight * .8 ? ['ONLY BLOOD'] : ['ONLY', 'BLOOD'] });

let stops = [], lastY = -1;
function measure() { stops = secs.map((s) => { const r = s.getBoundingClientRect(), t = r.top + scrollY; return [s.classList.contains('hero') ? 0 : s.classList.contains('under') ? t + innerHeight * .1 : t + innerHeight * .62, +s.dataset.y]; }); }
/** Scroll position to height in the body, easing between sections so each one gets a pause. */
function height() {
  const p = scrollY; if (p <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (p < stops[i][0]) { const [a, ya] = stops[i - 1], [b, yb] = stops[i]; let t = (p - a) / (b - a); t = t * .45 + .55 * t * t * (3 - 2 * t); return ya + (yb - ya) * t; }
  return stops.at(-1)[1];
}
function enter() { root.classList.remove('falling'); ui.show('site'); measure(); title.fill = 0; title.layout(); }

document.addEventListener('click', (e) => { if (!e.target.closest('[data-play]') || e.metaKey || e.ctrlKey) return; e.preventDefault(); root.classList.remove('falling'); ui.start(0); });
let mx = 0, my = 0; addEventListener('pointermove', (e) => { mx = (e.clientX / innerWidth - .5) * -.34; my = (e.clientY / innerHeight - .5) * -.22; }, { passive: true });
let rs; addEventListener('resize', () => { measure(); clearTimeout(rs); rs = setTimeout(() => title.layout(), 200); });

game.tour(ui.seed); game.tune(); measure(); enter(); load.done();
let last = performance.now(); game.look = [0, 0];
(function tick(t) {
  requestAnimationFrame(tick); const dt = Math.min(.05, Math.max(.001, (t - last) / 1000 || .016)); last = t; if (ui.screen !== 'site' || document.hidden) return;
  game.tourY = height(); game.look[0] += (mx - game.look[0]) * (1 - Math.exp(-4 * dt)); game.look[1] += (my - game.look[1]) * (1 - Math.exp(-4 * dt));
  const y = game.cam.ty ?? game.tourY, d = Math.max(0, 1 - scrollY / (innerHeight * .75)); title.dim = d; title.on = d > .01; document.getElementById('title').style.opacity = d; if (title.on) title.frame(dt);
  root.classList.toggle('falling', scrollY > innerHeight * .5 && scrollY < stops.at(-1)[0] - innerHeight * .45); const v = Math.round(cm(y)); if (v !== lastY) { lastY = v; num.textContent = v; you.setAttribute('transform', `translate(0 ${180 - v})`); }
})(last);
game.run(); window.game = game; window.ui = ui;
