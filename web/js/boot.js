// Shared start-up for the play page and the website.
import { Game, parseSeed, randomSeed } from './game.js';
import { UI, loadSettings, figurePath } from './ui.js';

/** Loading screen: the figure fills with blood from the feet up. */
function loader() {
  const el = document.querySelector('.load'), path = figurePath();
  el.innerHTML = `<svg viewBox="-36 -2 72 184" role="img" aria-label="Loading"><defs><clipPath id="ld"><path d="${path}"/></clipPath></defs><rect clip-path="url(#ld)" x="-40" y="182" width="80" height="190" fill="#e4131f"/><path d="${path}" fill="none" stroke="#efe4d2" stroke-width=".7"/></svg>`;
  const rect = el.querySelector('rect');
  return { set: (p) => rect.setAttribute('y', 182 - 184 * p), done: () => el.classList.add('done'), fail: (m) => { el.innerHTML = `<p>${m}</p>`; } };
}

export async function boot(opt = {}) {
  const load = loader(), set = loadSettings();
  try {
    const game = new Game(document.getElementById('stage'), set);
    await game.load(load.set);
    // A bare + in a query string reads back as a space: ?body=A+4F2A means A+, not A.
    const asked = new URLSearchParams(location.search).get('body')?.replace(/^(AB|A|B|O) /i, '$1+');
    const seed = parseSeed(asked) ?? randomSeed();
    const ui = new UI(game, document.body, { seed, ...opt });
    ui.opt.onSettings = () => { game.audio.setVolume(set.volume); game.fx.calm = set.calm; };
    return { game, ui, load, set, seed };
  } catch (e) {
    console.error(e);
    load.fail(/WebGL|float/.test(e.message) ? 'This body needs WebGL 2 with float render targets. Try a current desktop version of Chrome, Edge, Firefox or Safari.' : `The body did not load: ${e.message}`);
    document.documentElement.dataset.failed = '';
    throw e;
  }
}
