import { h, btn } from '../lib/dom.js';
import { changed, uid } from '../lib/api.js';
import { layoutThumb } from './frameSvg.js';
import { wallSize } from './stage.js';

export async function compareView(root, project) {
  const { W, H } = wallSize(project);
  root.append(
    h('div mb-4 flex flex-wrap items-end gap-2',
      h('div mr-auto', h('h1 text-4xl', 'Compare'), h('p text-sm text-text-muted', 'Every layout side by side, at the same scale.')),
      btn('New layout', 'plus', {
        onclick: () => {
          const l = { id: uid('l'), name: `Layout ${project.layouts.length + 1}`, placements: [], createdAt: new Date().toISOString() };
          project.layouts.push(l);
          changed();
          location.hash = `#/p/${project.id}/plan/${l.id}`;
        },
      }, 'btn-primary')),
  );
  if (!project.layouts.length) {
    root.append(h('p text-text-muted', 'No layouts yet. Open Plan to make one.'));
    return;
  }
  root.append(h('div grid gap-4 sm:grid-cols-2 xl:grid-cols-3', project.layouts.map((l) => h('a card block overflow-hidden', { href: `#/p/${project.id}/plan/${l.id}` },
    h('div bg-surface-2', layoutThumb(project, l, { W, H })),
    h('div flex items-center gap-2 p-3',
      h('span font-display text-2xl truncate', l.name),
      h('span measure ml-auto text-xs text-text-muted', `${l.placements.length} frames`))))));
}
