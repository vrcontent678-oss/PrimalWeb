// Menu, code blocks and demos for the course pages. To add a lesson, make the page and list it here.
const LESSONS = [
  ['Getting started', [['index', 'Start here'], ['setup', 'Files and a local server']]],
  ['Building the world', [['scene', 'Your first scene'], ['world', 'Hills and trees'], ['collision', 'Making things solid']]],
  ['Playing in VR', [['vr', 'Getting into VR'], ['movement', 'Moving with your arms'], ['buttons', 'Buttons you can poke'], ['spectator', 'The spectator camera']]],
  ['Other players', [['multiplayer', 'Rooms and players'], ['voice', 'Voice chat'], ['modes', 'Game modes']]],
  ['Finishing up', [['performance', 'Keeping it fast'], ['publishing', 'Putting it online']]],
];
const flat = LESSONS.flatMap(([, list]) => list), page = location.pathname.split('/').pop().replace('.html', '') || 'index', here = flat.findIndex(([id]) => id === page);
const link = (id) => (id === 'index' ? './' : id + '.html');
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

// menu
const groups = LESSONS.map(([title, list]) => el('section', {}, el('h2', { textContent: title }), el('ol', {}, ...list.map(([id, name]) => { const a = el('a', { href: link(id), textContent: name }); if (id === page) a.setAttribute('aria-current', 'page'); return el('li', {}, a); }))));
const menu = el('details', { open: innerWidth > 860 }, el('summary', { textContent: 'All lessons' }), ...groups, el('a', { className: 'play', href: '../', textContent: 'Play PrimalWeb' }));
document.body.append(el('a', { className: 'skip', href: '#content', textContent: 'Skip to the lesson' }), el('nav', { className: 'side', ariaLabel: 'Lessons' }, el('a', { className: 'home', href: './', textContent: 'PrimalWeb Course' }), menu));
matchMedia('(min-width: 861px)').addEventListener('change', (e) => { menu.open = e.matches; });

// colours for code
const TOKENS = /(\/\/[^\n]*)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|\b(const|let|function|return|if|else|for|of|in|while|new|await|async|import|from|export|try|catch|continue|true|false|null|class|this)\b|\b(\d+(?:\.\d+)?)\b/g;
function paint(pre, text) {
  pre.textContent = ''; let at = 0;
  if (!('plain' in pre.dataset)) for (const m of text.matchAll(TOKENS)) { pre.append(text.slice(at, m.index), el('span', { className: m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : 'n', textContent: m[0] })); at = m.index + m[0].length; }
  pre.append(text.slice(at));
}
// Code comes out of the example files themselves, so a lesson can't drift away from what runs.
const files = {};
const read = (name) => (files[name] ??= fetch(`examples/${name}.html`).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }));
function part(source, name) {
  const lines = source.split(/\r?\n/), from = lines.findIndex((l) => l.trim() === '// #part ' + name);
  if (from < 0) throw new Error('no part ' + name);
  return lines.slice(from + 1, lines.findIndex((l, i) => i > from && l.trim() === '// #end')).join('\n');
}
async function showCode(pre) {
  const { from, part: name, title } = pre.dataset; let text = pre.textContent.replace(/^\n|\s+$/g, '');
  const copy = el('button', { type: 'button', textContent: 'Copy' }), box = el('div', { className: 'code' }, el('header', {}, el('span', { textContent: from ? `examples/${from}.html` : title || '' }), copy));
  pre.before(box); box.append(pre); pre.tabIndex = 0;
  copy.onclick = async () => { try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { copy.textContent = 'Press Ctrl+C'; getSelection().selectAllChildren(pre); } setTimeout(() => { copy.textContent = 'Copy'; }, 1600); };
  if (from) { try { text = part(await read(from), name); } catch { pre.dataset.plain = ''; text = `Could not load this code. Open examples/${from}.html instead.`; } }
  paint(pre, text);
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('pre').forEach(showCode);
  for (const d of document.querySelectorAll('[data-demo]')) {
    const src = `examples/${d.dataset.demo}.html`, run = el('button', { type: 'button', textContent: 'Run the demo' }), stage = el('div', { className: 'stage' }, run), text = d.textContent.trim();
    run.onclick = () => stage.replaceWith(el('iframe', { src, title: text, allow: 'xr-spatial-tracking; fullscreen; microphone; autoplay' })); // only load what people ask for
    d.replaceChildren(stage, el('figcaption', {}, text + ' ', el('a', { href: src, target: '_blank', textContent: 'Open in its own tab' })));
  }
  const nav = el('nav', { className: 'pager', ariaLabel: 'Previous and next' });
  for (const [step, word] of [[-1, 'Previous'], [1, 'Next']]) { const l = flat[here + step]; if (here >= 0 && l) nav.append(el('a', { href: link(l[0]) }, el('span', { textContent: word }), l[1])); }
  document.querySelector('main').append(nav);
});
