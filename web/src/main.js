import './style.css';
import { h, clear, icon, MARK, toast } from './lib/dom.js';
import { state, onState, openProject, changed, closeProject } from './lib/api.js';
import { projectsView } from './views/projects.js';
import { framesView } from './views/frames.js';
import { wallView } from './views/wall.js';
import { editorView } from './views/editor.js';
import { compareView } from './views/compare.js';
import { guideView } from './views/guide.js';

const app = document.getElementById('app');
let cleanup = null;

const TABS = [
  { id: 'frames', label: 'Frames', icon: 'frame' },
  { id: 'wall', label: 'Wall', icon: 'wall' },
  { id: 'plan', label: 'Plan', icon: 'plan' },
  { id: 'compare', label: 'Compare', icon: 'compare' },
];

function themeToggle() {
  const cur = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const b = h('button btn btn-ghost btn-icon', { 'aria-label': 'Switch light or dark', title: 'Light or dark' });
  const paint = () => { b.innerHTML = icon(cur() === 'dark' ? 'sun' : 'moon'); };
  b.onclick = () => {
    const next = cur() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('wallplan.theme', next); } catch {}
    paint();
  };
  paint();
  return b;
}

function statusBadge() {
  const el = h('span measure text-xs text-text-muted', { 'aria-live': 'polite' });
  const paint = () => {
    const t = { saved: 'Saved', saving: 'Saving', dirty: 'Unsaved', error: 'Not saved' }[state.status] || '';
    el.textContent = t;
    el.style.color = state.status === 'error' ? 'var(--at-danger)' : '';
    el.title = state.status === 'error' ? state.lastError || '' : '';
  };
  paint();
  return { el, paint };
}

function header(route) {
  const p = state.project;
  const status = statusBadge();
  const nameInput = p && h('input min-w-0 flex-1 truncate bg-transparent font-display text-2xl outline-none sm:flex-none sm:w-64', {
    value: p.name, 'aria-label': 'Project name',
    onchange: (e) => { p.name = e.target.value.trim() || 'My wall'; changed(); },
  });
  const el = h('header no-print sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur',
    h('div mx-auto flex max-w-7xl items-center gap-3 px-3 py-2',
      h('a flex items-center gap-2', { href: '#/', 'aria-label': 'All walls' }, h('span', { html: MARK }), p ? null : h('span font-display text-2xl font-semibold', 'Wallplan')),
      nameInput,
      h('div ml-auto flex items-center gap-2', p ? status.el : null, themeToggle())),
    p && h('nav mx-auto flex max-w-7xl overflow-x-auto px-1', { 'aria-label': 'Project' },
      TABS.map((t) => h('a tab flex items-center gap-1.5', {
        href: `#/p/${p.id}/${t.id}`, class: route.tab === t.id || (t.id === 'plan' && route.tab === 'guide') ? 'is-active' : '',
        'aria-current': route.tab === t.id ? 'page' : null,
      }, h('span', { html: icon(t.icon) }), t.label))),
    h('div rail opacity-60'));
  return { el, status };
}

function parse() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] !== 'p' || !parts[1]) return { view: 'projects' };
  return { view: 'project', id: parts[1], tab: parts[2] || 'frames', arg: parts[3] };
}

let unlisten = null;
async function route() {
  cleanup?.();
  cleanup = null;
  unlisten?.();
  const r = parse();
  clear(app);
  if (r.view === 'projects') {
    closeProject();
    app.append(header(r).el);
    const main = h('main mx-auto max-w-7xl p-4');
    app.append(main);
    cleanup = await projectsView(main);
    return;
  }
  try {
    await openProject(r.id);
  } catch (err) {
    app.append(header({}).el, h('main p-6', h('p', `Could not open this wall: ${err.message}`), h('a btn mt-3', { href: '#/' }, 'All walls')));
    return;
  }
  const hd = header(r);
  app.append(hd.el);
  const full = r.tab === 'plan';
  const main = h(full ? 'main' : 'main mx-auto max-w-7xl p-3 sm:p-4');
  app.append(main);
  unlisten = onState(() => {
    hd.status.paint();
    if (state.conflict) {
      state.conflict = false;
      toast('This wall was changed on another device. Reloaded the latest version.', 4000);
      route();
    }
  });
  const views = { frames: framesView, wall: wallView, plan: editorView, compare: compareView, guide: guideView };
  const v = views[r.tab] || framesView;
  cleanup = await v(main, state.project, r.arg);
}

window.addEventListener('hashchange', route);
route();
