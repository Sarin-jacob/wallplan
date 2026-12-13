// Server API and the in-memory project with autosave.
import { CONFIG } from '../config.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function req(method, url, body, type = 'application/json') {
  // The API always answers JSON. Anything else came from a proxy in front of it,
  // typically a scale-to-zero "starting up" page while the server wakes: wait and retry.
  let res;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(url, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': type },
      body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
    });
    if ((res.headers.get('content-type') || '').includes('application/json')) break;
    if (attempt >= CONFIG.wakeRetries) throw new Error('The server did not answer. Is it running?');
    await sleep(CONFIG.wakeRetryMs);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `${res.status} ${res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  list: () => req('GET', '/api/projects'),
  create: (name) => req('POST', '/api/projects', { name }),
  get: (id) => req('GET', `/api/projects/${id}`),
  put: (p) => req('PUT', `/api/projects/${p.id}`, p),
  remove: (id) => req('DELETE', `/api/projects/${id}`),
  upload: (id, blob) => req('POST', `/api/projects/${id}/img`, blob, blob.type || 'image/jpeg').then((r) => r.name),
};

export const imgUrl = (pid, name) => (name ? `/api/projects/${pid}/img/${name}` : '');

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 9);

/**
 * The open project. Views change `state.project` in place, then call `changed()`.
 * Saves are debounced and serialised; a 409 means another device saved first.
 */
export const state = {
  project: null,
  status: 'saved', // saved | saving | dirty | error
  listeners: new Set(),
};

let timer = null, saving = null, pending = false;

function emit() { for (const fn of state.listeners) fn(state); }

export function onState(fn) { state.listeners.add(fn); return () => state.listeners.delete(fn); }

export async function openProject(id) {
  if (state.project?.id === id) return state.project;
  await flush();
  state.project = normalise(await api.get(id));
  state.status = 'saved';
  emit();
  return state.project;
}

export function closeProject() { state.project = null; }

function normalise(p) {
  p.frames ||= [];
  p.layouts ||= [];
  for (const f of p.frames) f.hanger ||= { type: 'none' };
  if (p.wall) p.wall.items ||= [];
  return p;
}

export function changed() {
  state.status = 'dirty';
  emit();
  clearTimeout(timer);
  timer = setTimeout(save, CONFIG.saveDelayMs);
}

async function save() {
  if (!state.project) return;
  if (saving) { pending = true; return; }
  const p = state.project;
  state.status = 'saving';
  emit();
  saving = api.put(p).then((out) => {
    // Keep local edits made while saving; only take the server's bookkeeping.
    if (state.project === p) Object.assign(p, { rev: out.rev, updatedAt: out.updatedAt });
    state.status = pending ? 'dirty' : 'saved';
  }).catch(async (err) => {
    state.status = 'error';
    if (err.status === 409) {
      state.conflict = true;
      state.project = normalise(await api.get(p.id));
    }
    state.lastError = err.message;
  }).finally(() => {
    saving = null;
    emit();
    if (pending) { pending = false; save(); }
  });
  await saving;
}

export async function flush() {
  if (timer) { clearTimeout(timer); timer = null; if (state.status === 'dirty') await save(); }
  if (saving) await saving;
}

/** Save, then redraw the current page. */
export async function refresh() {
  await flush();
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

window.addEventListener('beforeunload', (e) => {
  if (state.status === 'dirty' || state.status === 'saving') { save(); e.preventDefault(); }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
