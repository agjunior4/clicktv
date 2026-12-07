// Camada da TV LG (webOS): faz o papel do "preload" do Electron.
// - Pedidos à API Xtream: pelo serviço do app (mesma identificação do app Android) e, se falhar, direto.
// - Dados salvos: localStorage da TV.
// - Botões do controle remoto viram as teclas que o resto do app já entende.

const APP_ID = 'br.com.clicktv';
const SERVICE = `luna://${APP_ID}.service/`;
const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
const STORE_PREFIX = 'clicktv:';
const isWebOS = typeof window.PalmServiceBridge !== 'undefined' || typeof window.PalmSystem !== 'undefined';

// ---------------- Luna (serviços do sistema / do app) ----------------

const pendingBridges = new Set(); // guarda a ponte até a resposta (senão o coletor de lixo some com ela)
function luna(uri, params, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    if (typeof window.PalmServiceBridge === 'undefined') { reject(new Error('sem PalmServiceBridge')); return; }
    const bridge = new window.PalmServiceBridge();
    pendingBridges.add(bridge);
    const timer = setTimeout(() => { pendingBridges.delete(bridge); reject(new Error('timeout')); }, timeoutMs);
    bridge.onservicecallback = (msg) => {
      clearTimeout(timer);
      pendingBridges.delete(bridge);
      try { resolve(JSON.parse(msg)); } catch (e) { reject(e); }
    };
    bridge.call(uri, JSON.stringify(params || {}));
  });
}

// ---------------- HTTP ----------------

function apiUrl(base, req) {
  const parts = [`username=${encodeURIComponent(req.username)}`, `password=${encodeURIComponent(req.password)}`];
  if (req.action) parts.push(`action=${encodeURIComponent(req.action)}`);
  Object.keys(req.params || {}).forEach((k) => parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(String(req.params[k]))}`));
  return `${base.replace(/\/+$/, '')}/player_api.php?${parts.join('&')}`;
}

function xhrGet(url, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.timeout = timeoutMs;
    x.onload = () => resolve({ status: x.status, text: x.responseText });
    x.onerror = () => resolve({ error: 'Não foi possível conectar ao servidor. Verifique o endereço e a internet da TV.' });
    x.ontimeout = () => resolve({ error: 'O servidor demorou demais para responder.' });
    x.send();
  });
}

let serviceWorks = isWebOS; // se o serviço falhar uma vez por motivo da TV, usa direto daí em diante
async function httpGet(url) {
  if (serviceWorks) {
    try {
      const r = await luna(`${SERVICE}get`, { url });
      if (r && r.returnValue && typeof r.status === 'number') return { status: r.status, text: r.text || '' };
      if (r && r.timeout) return { error: 'O servidor demorou demais para responder.' };
      if (r && r.netError) return { error: 'Não foi possível conectar ao servidor. Verifique o endereço e a internet da TV.' };
      // Resposta grande demais ou serviço indisponível: tenta direto.
    } catch (e) {
      serviceWorks = false;
    }
  }
  return xhrGet(url);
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
    return { error: 'Servidor respondeu com erro 404: o endereço não parece ser de um servidor Xtream. Use o mesmo endereço que funciona no celular (ex.: http://servidor.com:8080).' };
  }
  if (resp.status === 0) return { error: 'Não foi possível conectar ao servidor. Verifique o endereço e a internet da TV.' };
  if (resp.status < 200 || resp.status >= 300) return { error: `Servidor respondeu com erro ${resp.status}.` };
  const text = (resp.text || '').replace(/^﻿/, '').trim();
  if (!text) return { error: 'Resposta vazia do servidor.' };
  let data;
  try { data = JSON.parse(text); } catch (e) {
    return { error: 'Resposta inválida. Verifique se o endereço do servidor está correto.' };
  }
  return base !== req.server ? { data, server: base } : { data };
}

// ---------------- Dados salvos ----------------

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
  } catch (e) { /* armazenamento cheio: segue sem salvar */ }
  return Promise.resolve(true);
}

// ---------------- Abrir trailer no app do YouTube ----------------

function openExternal(url) {
  const m = /(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/i.exec(url || '');
  if (!m || !isWebOS) return Promise.resolve(false);
  return luna('luna://com.webos.applicationManager/launch', {
    id: 'youtube.leanback.v4',
    params: { contentTarget: `https://www.youtube.com/tv?v=${m[1]}` },
  }).then((r) => !!(r && r.returnValue)).catch(() => false);
}

function exit() {
  if (window.webOS && typeof window.webOS.platformBack === 'function') window.webOS.platformBack();
  else if (window.PalmSystem && typeof window.PalmSystem.platformBack === 'function') window.PalmSystem.platformBack();
  else window.close();
}

window.native = {
  isTV: true,
  deviceLabel: 'nesta TV',
  nativeMedia: isWebOS, // no navegador de teste usa hls.js/mpegts.js
  xtream,
  storeAll,
  storeSet,
  info: () => Promise.resolve({ version: VERSION, platform: 'webos', tv: true }),
  openExternal,
  setFullscreen: () => Promise.resolve(),
  onFullscreen: () => {},
  exit,
};

// ---------------- Controle remoto ----------------
// Códigos do controle LG que o navegador não traduz em "key".
const KEYMAP = {
  461: 'Escape', // Voltar
  415: 'MediaPlay',
  19: 'MediaPause',
  413: 'MediaStop',
  412: 'MediaRewind',
  417: 'MediaFastForward',
  33: 'PageUp', // CH +
  34: 'PageDown', // CH −
  13: 'Enter',
  37: 'ArrowLeft',
  38: 'ArrowUp',
  39: 'ArrowRight',
  40: 'ArrowDown',
};
for (let d = 0; d <= 9; d++) KEYMAP[48 + d] = String(d);

window.addEventListener('keydown', (e) => {
  if (e.__clicktv) return;
  const mapped = KEYMAP[e.keyCode];
  if (!mapped || mapped === e.key) return;
  // Dentro de campos de texto, os números e o Enter seguem normais.
  const t = e.target;
  if (t && t.tagName === 'INPUT' && e.keyCode !== 461 && (e.key && e.key !== 'Unidentified')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const ev = new KeyboardEvent('keydown', { key: mapped, bubbles: true, cancelable: true });
  ev.__clicktv = true;
  (document.activeElement || document.body).dispatchEvent(ev);
}, true);

// O app volta a aparecer depois de ficar em segundo plano: retoma o vídeo se estava tocando.
document.addEventListener('visibilitychange', () => {
  const v = document.querySelector('.player-video');
  if (!v) return;
  if (document.hidden) { v.dataset.wasPlaying = v.paused ? '' : '1'; v.pause(); } else if (v.dataset.wasPlaying) v.play().catch(() => {});
});
