// Dados salvos no computador: sessão, favoritos, progresso, canais recentes e preferências.

let data = {};
const listeners = new Set();

export async function initStore() {
  data = (await window.native.storeAll()) || {};
}

function set(key, value) {
  data[key] = value;
  window.native.storeSet(key, value);
  listeners.forEach((fn) => fn(key));
}

export function onStoreChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------- Sessão ----------
export const getCredentials = () => data.credentials || null;
export const saveCredentials = (c) => set('credentials', c || null);
export const getLastLogin = () => data.lastLogin || null; // servidor/usuário para preencher o login
export const saveLastLogin = (v) => set('lastLogin', v);

// ---------- Favoritos (Minha Lista) ----------
// item: { kind: 'LIVE'|'MOVIE'|'SERIES', id, title, image, addedAt }
export const favorites = () => data.favorites || [];
export const favKey = (kind, id) => `${kind}:${id}`;
export const isFavorite = (kind, id) => favorites().some((f) => favKey(f.kind, f.id) === favKey(kind, id));

/** Retorna true se passou a ser favorito. */
export function toggleFavorite(item) {
  const list = favorites().slice();
  const key = favKey(item.kind, item.id);
  const idx = list.findIndex((f) => favKey(f.kind, f.id) === key);
  if (idx >= 0) {
    list.splice(idx, 1);
    set('favorites', list);
    return false;
  }
  list.unshift({ kind: item.kind, id: String(item.id), title: item.title, image: item.image || null, addedAt: Date.now() });
  set('favorites', list);
  return true;
}

// ---------- Continuar assistindo ----------
// item: { kind: 'MOVIE'|'EPISODE', id, title, image, positionMs, durationMs, seriesId, subtitle, updatedAt }
export const progressList = () => (data.progress || []).slice().sort((a, b) => b.updatedAt - a.updatedAt);
export const progressFor = (kind, id) => (data.progress || []).find((p) => p.kind === kind && p.id === String(id)) || null;

export function saveProgress(item) {
  let list = (data.progress || []).filter((p) => !(p.kind === item.kind && p.id === String(item.id)));
  // Para séries, mantém só o último episódio assistido no "Continuar assistindo".
  if (item.seriesId) list = list.filter((p) => p.seriesId !== item.seriesId || p.kind !== 'EPISODE');
  list.unshift({ ...item, id: String(item.id), updatedAt: Date.now() });
  set('progress', list.slice(0, 40));
}

export function removeProgress(kind, id) {
  set('progress', (data.progress || []).filter((p) => !(p.kind === kind && p.id === String(id))));
}

/** Episódios assistidos até o fim (para marcar na lista de episódios). */
export const watched = () => data.watched || {};
export function markWatched(key) {
  const w = { ...watched(), [key]: Date.now() };
  const keys = Object.keys(w);
  if (keys.length > 3000) keys.sort((a, b) => w[a] - w[b]).slice(0, keys.length - 3000).forEach((k) => delete w[k]);
  set('watched', w);
}

// ---------- Canais recentes ----------
export const recentChannels = () => data.recentLive || [];
export function pushRecentChannel(id) {
  const list = [String(id), ...recentChannels().filter((x) => x !== String(id))].slice(0, 30);
  set('recentLive', list);
}

// ---------- Preferências ----------
export const liveFormat = () => data.liveFormat || 'ts';
export const setLiveFormat = (f) => set('liveFormat', f);

const DEFAULT_PLAYER = { audioLanguage: null, textLanguage: null, subtitlesOn: null, format: 0, subtitleSize: 1, volume: 1, muted: false };
export const playerPrefs = () => ({ ...DEFAULT_PLAYER, ...(data.playerPrefs || {}) });
export const updatePlayerPrefs = (patch) => set('playerPrefs', { ...playerPrefs(), ...patch });
