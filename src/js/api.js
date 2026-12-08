// Acesso ao servidor IPTV (padrão Xtream Codes), com cache em memória por sessão.
import { normalize } from './util.js';
import * as store from './store.js';

export class AuthError extends Error {}

let credentials = null;
let account = null;
const cache = new Map();

export const getAccount = () => account;
export const getCreds = () => credentials;

async function call(c, action, params) {
  const r = await window.native.xtream({ server: c.server, username: c.username, password: c.password, action, params });
  if (r.error) throw r.auth ? new AuthError(r.error) : new Error(r.error);
  if (r.server) c.server = r.server; // endereço corrigido (sem caminho extra)
  return r.data;
}

function creds() {
  if (!credentials) throw new AuthError('Sessão expirada. Faça login novamente.');
  return credentials;
}

/** Cache de uma promessa (se falhar, permite tentar de novo). */
function cached(key, loader) {
  if (!cache.has(key)) {
    const p = loader().catch((e) => { cache.delete(key); throw e; });
    cache.set(key, p);
  }
  return cache.get(key);
}

// ---------------- Leitura tolerante do JSON (os painéis são inconsistentes) ----------------

const arr = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);

export function str(o, key) {
  if (!o) return null;
  let v = o[key];
  if (Array.isArray(v)) v = v[0];
  if (v === null || v === undefined || typeof v === 'object') return null;
  v = String(v).trim();
  return v && v !== 'null' ? v : null;
}
const num = (o, key) => {
  const s = str(o, key);
  if (s === null) return null;
  const n = Number(s.replace(',', '.'));
  return isFinite(n) ? n : null;
};
const int = (o, key) => { const n = num(o, key); return n === null ? null : Math.trunc(n); };
const bool = (o, key) => { const s = str(o, key); return s === '1' || (s || '').toLowerCase() === 'true'; };

// ---------------- Endereço do servidor ----------------

/**
 * Aceita "servidor.com:8080", "http://servidor.com:8080/" ou link M3U completo
 * ("http://host:8080/get.php?username=x&password=y&type=m3u_plus").
 */
export function parseServer(input) {
  let raw = (input || '').trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) raw = 'http://' + raw;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (!url.hostname) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length && /\.php$/i.test(segments[segments.length - 1])) segments.pop();
  const path = segments.length ? '/' + segments.join('/') : '';
  return {
    server: `${url.protocol}//${url.host}${path}`,
    username: url.searchParams.get('username'),
    password: url.searchParams.get('password'),
  };
}

// ---------------- Sessão ----------------

function parseAccount(u, s) {
  return {
    username: str(u, 'username') || '',
    status: str(u, 'status') || 'Active',
    expiresAt: int(u, 'exp_date') > 0 ? int(u, 'exp_date') : null,
    isTrial: bool(u, 'is_trial'),
    activeConnections: int(u, 'active_cons') || 0,
    maxConnections: int(u, 'max_connections') || 1,
    createdAt: int(u, 'created_at'),
    timezone: str(s, 'timezone'),
  };
}

export async function login(c) {
  const root = obj(await call(c));
  if (!root) throw new AuthError('Servidor não reconheceu a requisição.');
  const user = obj(root.user_info);
  if (!user || str(user, 'auth') === '0') throw new AuthError('Usuário ou senha inválidos.');
  const info = parseAccount(user, obj(root.server_info));
  const status = info.status.toLowerCase();
  if (status === 'expired') throw new AuthError('Sua assinatura expirou.');
  if (status === 'banned' || status === 'disabled') throw new AuthError('Conta bloqueada pelo provedor.');
  credentials = c;
  account = info;
  cache.clear();
  store.saveCredentials(c);
  store.saveLastLogin({ server: c.server, username: c.username });
  return info;
}

/** Restaura a sessão salva sem travar se o servidor estiver fora do ar. */
export function restoreSession() {
  const saved = store.getCredentials();
  if (!saved) return false;
  credentials = saved;
  refreshAccount().catch(() => {});
  return true;
}

export async function refreshAccount() {
  const root = obj(await call(creds()));
  const user = obj(root && root.user_info);
  if (user) account = parseAccount(user, obj(root.server_info));
  return account;
}

export function logout() {
  store.saveCredentials(null);
  credentials = null;
  account = null;
  cache.clear();
}

export function clearCache() { cache.clear(); }

// ---------------- Catálogo ----------------

const categories = (action) => cached(action, async () =>
  arr(await call(creds(), action)).map(obj).filter(Boolean)
    .map((o) => ({ id: str(o, 'category_id'), name: str(o, 'category_name') || 'Outros' }))
    .filter((c) => c.id));

export const liveCategories = () => categories('get_live_categories');
export const movieCategories = () => categories('get_vod_categories');
export const seriesCategories = () => categories('get_series_categories');

function uniqueBy(list, key) {
  const seen = new Set();
  return list.filter((x) => (seen.has(x[key]) ? false : (seen.add(x[key]), true)));
}

export const channels = () => cached('live', async () => uniqueBy(
  arr(await call(creds(), 'get_live_streams')).map(obj).filter(Boolean).map((o) => ({
    id: int(o, 'stream_id'),
    num: int(o, 'num') || 0,
    name: str(o, 'name') || 'Canal',
    logo: str(o, 'stream_icon'),
    categoryId: str(o, 'category_id'),
    hasArchive: bool(o, 'tv_archive'),
  })).filter((c) => c.id !== null), 'id'));

function parseMovie(o) {
  const rating = num(o, 'rating');
  const r5 = num(o, 'rating_5based');
  return {
    id: int(o, 'stream_id'),
    name: str(o, 'name') || 'Sem título',
    poster: str(o, 'stream_icon'),
    rating: rating > 0 ? rating : r5 > 0 ? r5 * 2 : null,
    categoryId: str(o, 'category_id'),
    added: int(o, 'added') || 0,
    extension: str(o, 'container_extension') || 'mp4',
  };
}

export const movies = () => cached('vod', async () => uniqueBy(
  arr(await call(creds(), 'get_vod_streams')).map(obj).filter(Boolean).map(parseMovie).filter((m) => m.id !== null), 'id'));

function parseSeries(o, id) {
  const rating = num(o, 'rating');
  return {
    id,
    name: str(o, 'name') || 'Sem título',
    cover: str(o, 'cover'),
    rating: rating > 0 ? rating : null,
    categoryId: str(o, 'category_id'),
    plot: str(o, 'plot'),
    genre: str(o, 'genre'),
    year: (str(o, 'releaseDate') || str(o, 'release_date') || str(o, 'year') || '').slice(0, 4) || null,
    lastModified: int(o, 'last_modified') || 0,
    backdrop: str(o, 'backdrop_path'),
  };
}

export const series = () => cached('series', async () => uniqueBy(
  arr(await call(creds(), 'get_series')).map(obj).filter(Boolean)
    .map((o) => (int(o, 'series_id') === null ? null : parseSeries(o, int(o, 'series_id')))).filter(Boolean), 'id'));

/** Índice de busca (nomes sem acento), montado uma vez por sessão. */
export const searchIndex = () => cached('index', async () => {
  const [ch, mv, sr] = await Promise.all([
    channels().catch(() => []), movies().catch(() => []), series().catch(() => []),
  ]);
  const map = (list) => list.map((x) => [normalize(x.name), x]);
  return { channels: map(ch), movies: map(mv), series: map(sr) };
});

/** Todos os termos precisam aparecer; quem começa com a busca vem primeiro. */
export function findIn(list, query, limit) {
  const q = normalize(query).trim();
  const terms = q.split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits = [];
  for (const entry of list) {
    if (terms.every((t) => entry[0].includes(t))) {
      hits.push(entry);
      if (hits.length >= 300) break;
    }
  }
  hits.sort((a, b) => Number(b[0].startsWith(q)) - Number(a[0].startsWith(q)));
  return hits.slice(0, limit).map((e) => e[1]);
}

// ---------------- Detalhes ----------------

const backdropOf = (o) => {
  const b = o && o.backdrop_path;
  if (Array.isArray(b)) return b.find((x) => typeof x === 'string' && x.trim()) || null;
  return str(o, 'backdrop_path');
};

export const movieInfo = (id) => cached('vodinfo:' + id, async () => {
  const root = obj(await call(creds(), 'get_vod_info', { vod_id: id }));
  if (!root) throw new Error('Filme não encontrado.');
  const info = obj(root.info) || {};
  const data = obj(root.movie_data) || {};
  const base = (await movies().catch(() => [])).find((m) => m.id === Number(id)) || {};
  const rating = num(info, 'rating');
  return {
    movie: {
      id: Number(id),
      name: str(data, 'name') || str(info, 'name') || base.name || 'Sem título',
      poster: str(info, 'movie_image') || str(info, 'cover_big') || base.poster || null,
      rating: rating > 0 ? rating : base.rating || null,
      categoryId: str(data, 'category_id') || base.categoryId || null,
      added: int(data, 'added') || base.added || 0,
      extension: str(data, 'container_extension') || base.extension || 'mp4',
    },
    backdrop: backdropOf(info),
    plot: str(info, 'plot') || str(info, 'description'),
    genre: str(info, 'genre'),
    cast: str(info, 'cast') || str(info, 'actors'),
    director: str(info, 'director'),
    releaseDate: str(info, 'releasedate') || str(info, 'release_date'),
    duration: str(info, 'duration'),
    trailer: str(info, 'youtube_trailer'),
  };
});

export const seriesInfo = (id) => cached('seriesinfo:' + id, async () => {
  const root = obj(await call(creds(), 'get_series_info', { series_id: id }));
  if (!root) throw new Error('Série não encontrada.');
  const info = obj(root.info) || {};
  const base = (await series().catch(() => [])).find((s) => s.id === Number(id)) || {};
  const s = parseSeries(info, Number(id));
  s.name = str(info, 'name') || base.name || s.name;
  s.cover = s.cover || base.cover || null;
  s.categoryId = s.categoryId || base.categoryId || null;
  s.plot = s.plot || base.plot || null;
  s.rating = s.rating || base.rating || null;
  s.year = s.year || base.year || null;
  s.genre = s.genre || base.genre || null;

  const episodes = [];
  const add = (o, seasonFallback) => {
    const epInfo = obj(o.info);
    const id = str(o, 'id');
    if (!id) return;
    episodes.push({
      id,
      season: int(o, 'season') ?? seasonFallback,
      number: int(o, 'episode_num') || 0,
      title: str(o, 'title') || 'Episódio',
      extension: str(o, 'container_extension') || 'mp4',
      plot: str(epInfo, 'plot'),
      image: str(epInfo, 'movie_image') || str(epInfo, 'cover_big'),
      duration: str(epInfo, 'duration'),
    });
  };
  const eps = root.episodes;
  if (obj(eps)) {
    for (const [season, list] of Object.entries(eps)) arr(list).map(obj).filter(Boolean).forEach((e) => add(e, Number(season) || 1));
  } else {
    arr(eps).forEach((seasonArr) => arr(seasonArr).map(obj).filter(Boolean).forEach((e) => add(e, 1)));
  }
  const seasons = new Map();
  episodes.sort((a, b) => a.season - b.season || a.number - b.number)
    .forEach((e) => { if (!seasons.has(e.season)) seasons.set(e.season, []); seasons.get(e.season).push(e); });
  return { series: s, backdrop: backdropOf(info) || base.backdrop || null, cast: str(info, 'cast'), director: str(info, 'director'), seasons };
});

// ---------------- Guia de programação ----------------

function decode(s) {
  if (!s) return null;
  try {
    const bin = atob(s);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return text.trim() ? text : s;
  } catch {
    return s;
  }
}

export async function shortEpg(streamId, limit = 4) {
  const root = obj(await call(creds(), 'get_short_epg', { stream_id: streamId, limit }));
  const now = Date.now() / 1000;
  return arr(root && root.epg_listings).map(obj).filter(Boolean).map((o) => ({
    title: decode(str(o, 'title')),
    description: decode(str(o, 'description')),
    start: int(o, 'start_timestamp'),
    end: int(o, 'stop_timestamp'),
  })).filter((e) => e.title && e.start && e.end && e.end > now);
}

const guideCache = new Map();

/** Programação das próximas horas de um canal (guardada por 15 min). */
export async function guideEpg(streamId) {
  const hit = guideCache.get(streamId);
  if (hit && Date.now() - hit.at < 15 * 60000) return hit.list;
  const list = (await shortEpg(streamId, 24)).sort((a, b) => a.start - b.start)
    .filter((e, i, all) => i === 0 || e.start !== all[i - 1].start);
  guideCache.set(streamId, { at: Date.now(), list });
  return list;
}

// ---------------- URLs de reprodução ----------------

/**
 * Usuário/senha no caminho do link, do jeito que os painéis Xtream (e o app Android) esperam:
 * caracteres como @ ! $ & + , ; = : ficam como estão (são válidos no caminho);
 * só o que quebraria o link (/ ? # % espaço e acentos) é codificado.
 */
export function pathPart(s) {
  return String(s).replace(/[^A-Za-z0-9\-._~!$&'()*+,;=:@]/g, (ch) => encodeURIComponent(ch));
}

export function liveUrl(streamId, format = store.liveFormat()) {
  const c = creds();
  return `${c.server}/live/${pathPart(c.username)}/${pathPart(c.password)}/${streamId}.${format}`;
}
export function movieUrl(m) {
  const c = creds();
  return `${c.server}/movie/${pathPart(c.username)}/${pathPart(c.password)}/${m.id}.${m.extension}`;
}
export function episodeUrl(e) {
  const c = creds();
  return `${c.server}/series/${pathPart(c.username)}/${pathPart(c.password)}/${e.id}.${e.extension}`;
}
