import { h, btn, confirmSheet, toast, fill } from '../lib/dom.js';
import { api, imgUrl } from '../lib/api.js';

export async function projectsView(root) {
  const list = h('div grid gap-4 sm:grid-cols-2 lg:grid-cols-3');
  const name = h('input input', { placeholder: 'Living room, hallway, stairs…', 'aria-label': 'New wall name' });
  const create = async () => {
    const p = await api.create(name.value);
    location.hash = `#/p/${p.id}/frames`;
  };
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });

  root.append(
    h('section mb-8 grid items-end gap-6 md:grid-cols-[1.2fr_1fr]',
      h('div',
        h('h1 text-5xl mb-2', 'Plan the wall before the first nail.'),
        h('p max-w-xl text-text-muted', 'Photograph your frames and your wall, try salon clusters, grids and rows at real scale, then print where every nail goes.')),
      h('div card p-4',
        h('label label', { for: 'new-wall' }, 'New wall'),
        h('div flex gap-2', Object.assign(name, { id: 'new-wall' }), btn('Create', 'plus', { onclick: create }, 'btn-primary')))),
    h('h2 text-3xl mb-3', 'Your walls'),
    list,
  );

  const paint = async () => {
    fill(list);
    let items = [];
    try { items = await api.list(); } catch (e) { list.append(h('p text-danger', `Could not load walls: ${e.message}`)); return; }
    if (!items.length) list.append(h('p text-text-muted', 'No walls yet. Create one above.'));
    for (const p of items) {
      const del = btn('Delete', 'trash', {
        iconOnly: true,
        onclick: async (e) => {
          e.preventDefault();
          if (!(await confirmSheet('Delete this wall?', `“${p.name}” and its photos move to the server's trash folder.`))) return;
          await api.remove(p.id);
          toast('Wall deleted');
          paint();
        },
      }, 'btn-ghost');
      list.append(h('a card group block overflow-hidden', { href: `#/p/${p.id}/frames` },
        h('div aspect-[16/9] bg-surface-2 bg-cover bg-center', { style: p.thumb ? { backgroundImage: `url(${imgUrl(p.id, p.thumb)})` } : {} }),
        h('div flex items-center gap-2 p-3',
          h('div min-w-0 flex-1',
            h('div truncate font-display text-2xl', p.name),
            h('div measure text-xs text-text-muted', `${p.frames} frames · ${p.layouts} layouts · ${new Date(p.updatedAt).toLocaleDateString()}`)),
          del)));
    }
  };
  await paint();
}
