// Camada do iPhone (Capacitor): faz o papel do "preload" do Electron.
// - Pedidos à API Xtream: pelo HTTP nativo do iOS (sem CORS), com a identificação do app Android.
// - Dados salvos: localStorage do app.
import { CapacitorHttp, Capacitor } from '@capacitor/core';

const USER_AGENT = 'ClickTV/1.1 (Linux; Android TV)';
const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
const STORE_PREFIX = 'clicktv:';
const isNative = Capacitor.isNativePlatform();

function apiUrl(base, req) {
  const parts = [`username=${encodeURIComponent(req.username)}`, `password=${encodeURIComponent(req.password)}`];
  if (req.action) parts.push(`action=${encodeURIComponent(req.action)}`);
  Object.keys(req.params || {}).forEach((k) => parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(req.params[k]))}`));
  return `${base.replace(/\/+$/, '')}/player_api.php?${parts.join('&')}`;
}

async function httpGet(url) {
  if (isNative) {
    try {
      const r = await CapacitorHttp.get({
        url,
        headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip' },
        responseType: 'text',
        connectTimeout: 30000,
        readTimeout: 30000,
      });
      // Se o servidor disse que é JSON, o iOS pode já entregar o objeto pronto.
      if (r.data && typeof r.data === 'object') return { status: r.status, json: r.data };
      return { status: r.status, text: r.data == null ? '' : String(r.data) };
    } catch (e) {
      const m = String((e && e.message) || e);
      if (/timed? ?out/i.test(m)) return { error: 'O servidor demorou demais para responder.' };
      return { error: 'Não foi possível conectar ao servidor. Verifique o endereço e a internet do celular.' };
    }
  }
  // Fora do iPhone (teste no navegador).
  try {
    const r = await fetch(url);
    return { status: r.status, text: await r.text() };
  } catch (e) {
    return { error: 'Não foi possível conectar ao servidor. Verifique o endereço e a internet do celular.' };
  }
}

function originOf(url) {
  const m = /^(https?:\/\/[^/?#]+)/i.exec(url);
  return m ? m[1] : url;
}

/** Mesma lógica do app do computador (main.js): caminho extra, 401/403, 404, JSON. */
async function xtream(req) {
  const bases = [req.server];
  const origin = originOf(req.server);
  if (origin !== req.server.replace(/\/+$/, '')) bases.push(origin);
  let resp;
  let base;
  for (base of bases) {
    resp = await httpGet(apiUrl(base, req));
    if (resp.error) return { error: resp.error };
    if (resp.status !== 404) break;
  }
  if (resp.status === 401 || resp.status === 403) return { error: `Acesso negado pelo servidor (${resp.status}). Confira usuário e senha.`, auth: true };
  if (resp.status === 404) {
    return { error: 'Servidor respondeu com erro 404: o endereço não parece ser de um servidor Xtream. Use o mesmo endereço que funciona na TV (ex.: http://servidor.com:8080).' };
  }
  if (resp.status < 200 || resp.status >= 300) return { error: `Servidor respondeu com erro ${resp.status}.` };
  let data = resp.json;
  if (data === undefined) {
    const text = (resp.text || '').replace(/^﻿/, '').trim();
    if (!text) return { error: 'Resposta vazia do servidor.' };
    try { data = JSON.parse(text); } catch (e) {
      return { error: 'Resposta inválida. Verifique se o endereço do servidor está correto.' };
    }
  }
  return base !== req.server ? { data, server: base } : { data };
}

function storeAll() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf(STORE_PREFIX) === 0) {
      try { out[k.slice(STORE_PREFIX.length)] = JSON.parse(localStorage.getItem(k)); } catch (e) { /* ignora */ }
    }
  }
  return Promise.resolve(out);
}

function storeSet(key, value) {
  try {
    if (value === undefined || value === null) localStorage.removeItem(STORE_PREFIX + key);
    else localStorage.setItem(STORE_PREFIX + key, JSON.stringify(value));
  } catch (e) { /* sem espaço: segue sem salvar */ }
  return Promise.resolve(true);
}

window.native = {
  phone: true,
  deviceLabel: 'no iPhone',
  nativeMedia: isNative, // o iPhone toca HLS e MP4 no player próprio
  xtream,
  storeAll,
  storeSet,
  info: () => Promise.resolve({ version: VERSION, platform: 'ios', phone: true }),
  openExternal: (url) => { window.open(url, '_blank'); return Promise.resolve(true); },
  setFullscreen: () => Promise.resolve(),
  onFullscreen: () => {},
};

// Ao voltar para o app, retoma o vídeo que estava tocando.
document.addEventListener('visibilitychange', () => {
  const v = document.querySelector('.player-video');
  if (!v) return;
  if (document.hidden) v.dataset.wasPlaying = v.paused ? '' : '1';
  else if (v.dataset.wasPlaying) v.play().catch(() => {});
});
