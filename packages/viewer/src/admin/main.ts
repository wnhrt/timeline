import './admin.css';
import type { PubEntry } from '@zeitlinie/core';
import { startViewer } from '../viewer';
import type { ViewerHandle } from '../viewer';
import { api } from './api';
import { openBatchTable } from './batchTable';
import { openManage } from './manage';
import { confirmDeleteText, entryToDraft, newDraft, openEntryForm } from './entryForm';

const POLL_MS = 300;
const POLL_MAX_MS = 10_000;

let handle: ViewerHandle | undefined;
let statusEl: HTMLElement;

function showError(message: string): void {
  const p = document.createElement('p');
  p.className = 'admin-error';
  p.setAttribute('role', 'alert');
  p.textContent = message;
  document.querySelector('main')?.prepend(p);
}

function clock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

function renderStatus(s: { lastRunAt?: string; lastError?: string; pending: boolean }): void {
  statusEl.classList.toggle('error', !!s.lastError);
  if (s.lastError) statusEl.textContent = `Fehler beim Veröffentlichen: ${s.lastError}`;
  else if (s.pending) statusEl.textContent = 'Wird veröffentlicht …';
  else if (s.lastRunAt) statusEl.textContent = `Veröffentlicht ${clock(s.lastRunAt)}`;
  else statusEl.textContent = 'Noch nicht veröffentlicht';
}

async function refreshStatus(): Promise<{ lastRunAt?: string } | undefined> {
  try {
    const s = await api.status();
    renderStatus(s);
    return s;
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Status unbekannt';
    return undefined;
  }
}

/** Wartet nach einer Änderung auf die Veröffentlichung (höchstens 10 s) und übernimmt dann das neue Manifest. */
async function afterChange(before: string | undefined): Promise<void> {
  statusEl.classList.remove('error');
  statusEl.textContent = 'Wird veröffentlicht …';
  const deadline = Date.now() + POLL_MAX_MS;
  for (;;) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const s = await refreshStatus();
    if (s && (s.lastRunAt !== before || Date.now() >= deadline)) break;
    if (!s && Date.now() >= deadline) break;
  }
  try {
    await handle?.checkManifest();
  } catch (err) {
    console.error(err);
  }
}

async function run(action: () => Promise<'saved' | 'deleted' | 'cancelled'>): Promise<void> {
  const before = (await refreshStatus())?.lastRunAt;
  const result = await action();
  if (result === 'cancelled') return;
  handle?.closeDetail();
  await afterChange(before);
}

async function newEntry(): Promise<void> {
  if (!handle) return;
  const categories = handle.categories();
  const first = categories[0];
  if (!first) {
    showError('Es gibt noch keine Kategorie. Bitte zuerst eine Kategorie anlegen.');
    return;
  }
  await run(() => openEntryForm({ draft: newDraft(first.id, handle!.view()), categories }));
}

async function batchEntries(): Promise<void> {
  if (!handle) return;
  const categories = handle.categories();
  if (!categories[0]) {
    showError('Es gibt noch keine Kategorie. Bitte zuerst eine Kategorie anlegen.');
    return;
  }
  await run(() => openBatchTable({ drafts: [], categories }));
}

async function manage(): Promise<void> {
  await run(() => openManage());
}

async function editEntry(e: PubEntry): Promise<void> {
  if (!handle) return;
  const base = await api.getEntry(e.id);
  await run(() => openEntryForm({ draft: entryToDraft(base), id: base.id, categories: handle!.categories(), base }));
}

async function deleteEntry(e: PubEntry): Promise<void> {
  if (!confirm(confirmDeleteText(e.t))) return;
  await run(async () => {
    await api.deleteEntry(e.id);
    return 'deleted';
  });
}

function button(label: string, onClick?: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

function guarded(fn: () => Promise<void>): () => void {
  return () => {
    fn().catch((err) => {
      console.error(err);
      alert(err instanceof Error ? err.message : 'Unerwarteter Fehler.');
    });
  };
}

function detailActions(e: PubEntry): HTMLElement[] {
  try {
    return [button('Bearbeiten', guarded(() => editEntry(e))), button('Löschen', guarded(() => deleteEntry(e)))];
  } catch (err) {
    console.error(err);
    return [];
  }
}

function buildBar(): void {
  const bar = document.getElementById('admin-bar');
  if (!bar) return;
  const nav = document.createElement('div');
  nav.className = 'admin-buttons';
  const batch = button('Mehrere Einträge', guarded(batchEntries));
  const meta = button('Kategorien & Epochen', guarded(manage));
  batch.id = 'admin-batch';
  meta.id = 'admin-meta';
  const create = button('Neuer Eintrag', guarded(newEntry));
  create.id = 'admin-new';
  statusEl = document.createElement('span');
  statusEl.id = 'admin-status';
  statusEl.setAttribute('role', 'status');
  const logout = document.createElement('form');
  logout.method = 'post';
  logout.action = '/admin/logout';
  const out = button('Abmelden');
  out.type = 'submit';
  logout.append(out);
  nav.append(create, batch, meta);
  bar.append(nav, statusEl, logout);
}

buildBar();
void refreshStatus();
startViewer({ dataBase: '/data/', detailActions })
  .then((h) => {
    handle = h;
  })
  .catch((err) => {
    console.error(err);
    showError('Die Zeitlinie konnte nicht geladen werden.');
  });
