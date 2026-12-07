// Utilidades da interface: criação de elementos, ícones, formatação.

/** Cria um elemento. attrs: class, style (obj), on* (eventos), dataset, demais atributos. */
export function h(tag, attrs, ...children) {
  const el = tag === 'svg' || tag === 'path' || tag === 'g' || tag === 'circle' || tag === 'rect'
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'text') el.textContent = v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// Ícones (Material Icons, licença Apache 2.0)
const ICONS = {
  search: 'M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  home: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z',
  live: 'M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3c-1.1 0-2 .89-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.11-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z',
  guide: 'M19 4h-1V2h-2v2H8V2H6v2H5c-1.11 0-1.99.9-1.99 2L3 20a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V10h14v10zM9 14H7v-2h2v2zm4 0h-2v-2h2v2zm4 0h-2v-2h2v2zm-8 4H7v-2h2v2zm4 0h-2v-2h2v2zm4 0h-2v-2h2v2z',
  movie: 'M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z',
  series: 'M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8 12.5v-9l6 4.5-6 4.5z',
  heart: 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z',
  heartOutline: 'M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.42 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.42 19.58 3 16.5 3zm-4.4 15.55l-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z',
  account: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z',
  play: 'M8 5v14l11-7z',
  pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
  info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
  star: 'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
  add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  back: 'M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z',
  close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
  fullscreen: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  fullscreenExit: 'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z',
  volume: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
  volumeOff: 'M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z',
  next: 'M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z',
  prev: 'M6 6h2v12H6zm3.5 6l8.5 6V6z',
  rewind: 'M11 18V6l-8.5 6 8.5 6zm.5-6l8.5 6V6l-8.5 6z',
  forward: 'M4 18l8.5-6L4 6v12zm9-12v12l8.5-6L13 6z',
  logout: 'M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z',
  left: 'M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z',
  right: 'M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
  up: 'M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z',
  down: 'M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z',
  list: 'M3 13h2v-2H3v2zm0 4h2v-2H3v2zm0-8h2V7H3v2zm4 4h14v-2H7v2zm0 4h14v-2H7v2zM7 7v2h14V7H7z',
  replay: 'M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z',
  eye: 'M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z',
  eyeOff: 'M12 7c2.76 0 5 2.24 5 5 0 .65-.13 1.26-.36 1.83l2.92 2.92c1.51-1.26 2.7-2.89 3.43-4.75-1.73-4.39-6-7.5-11-7.5-1.4 0-2.74.25-3.98.7l2.16 2.16C10.74 7.13 11.35 7 12 7zM2 4.27l2.28 2.28.46.46A11.804 11.804 0 0 0 1 12c1.73 4.39 6 7.5 11 7.5 1.55 0 3.03-.3 4.38-.84l.42.42L19.73 22 21 20.73 3.27 3 2 4.27zM7.53 9.8l1.55 1.55c-.05.21-.08.43-.08.65 0 1.66 1.34 3 3 3 .22 0 .44-.03.65-.08l1.55 1.55c-.67.33-1.41.53-2.2.53-2.76 0-5-2.24-5-5 0-.79.2-1.53.53-2.2zm4.31-.78l3.15 3.15.02-.16c0-1.66-1.34-3-3-3l-.17.01z',
  error: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z',
  refresh: 'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
};

export function icon(name, size = 24, cls = '') {
  const svg = h('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'icon ' + cls, 'aria-hidden': 'true' });
  svg.appendChild(h('path', { d: ICONS[name] || ICONS.info, fill: 'currentColor' }));
  return svg;
}

/** Logo Click TV (mesmo desenho do app Android). */
export function logo(size = 56) {
  const wrap = document.createElement('div');
  wrap.className = 'logo';
  wrap.style.width = wrap.style.height = size + 'px';
  wrap.innerHTML = LOGO_SVG;
  return wrap;
}

export const LOGO_SVG = `<svg viewBox="0 0 360 360" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
<path fill="#E5FA00" d="M79 0H281A79 79 0 0 1 360 79V281A79 79 0 0 1 281 360H79A79 79 0 0 1 0 281V79A79 79 0 0 1 79 0Z"/>
<g transform="translate(3 41)" fill="#090909">
<path d="M91 113Q95 89 84 98C68 111 54 175 75 171Q84 170 94 154L94 159L99 153L98 160L103 154C99 176 80 199 57 189C24 176 49 88 80 78C105 69 116 95 106 112L103 110L99 114L97 111L93 115Z"/>
<path d="M111 172L109 169L112 165Q118 69 126 35L130 38L135 29L138 32L138 41L142 37Q140 76 131 159Q152 152 177 152L174 156L180 158L174 161L179 164L169 165L176 168L122 183L120 180L115 184L115 178L111 180Z"/>
<path d="M146 142Q145 115 152 85L156 87L159 82L164 85L166 83L169 92L163 143L159 142L152 147L150 138Z"/>
<path d="M151.9 63.5a10.6 11.3 0 1 0 21.2 0a10.6 11.3 0 1 0 -21.2 0Z"/>
<path d="M214 90Q217 70 207 82C193 98 184 145 205 136Q210 134 219 120L218 127L227 118L224 130L230 125C221 158 189 165 176 144C160 117 188 49 221 61Q238 66 229 91L225 88L221 91L220 86Z"/>
<path d="M234 163Q236 68 245 19L249 21L254 15L256 19L259 16L263 22L259 80L289 52L290 56L296 55L294 61L298 62Q291 75 269 99Q295 148 311 169L311 174L305 172L307 179L302 176L300 179Q283 166 255 120L252 164L248 163L245 169L242 165L238 169L238 159Z"/>
</g>
<g transform="translate(119 241) rotate(-10)">
<path fill="#090909" d="M16 0H116A16 16 0 0 1 132 16V51A16 16 0 0 1 116 67H16A16 16 0 0 1 0 51V16A16 16 0 0 1 16 0Z"/>
<path fill="#E5FA00" d="M16 22Q16 18 20 20L40 32Q43 34 40 36L20 48Q16 50 16 46Z M48 14H84L82 23H70L65 54H54L60 23H46Z M85 14H96L99 41L112 14H124L103 54H90Z"/>
</g></svg>`;

/** Remove acentos e deixa minúsculo: "Ação" -> "acao". */
export function normalize(s) {
  return (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Limita requisições simultâneas. */
export function limiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || !queue.length) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    fn().then(resolve, reject).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
}

export function pad(n) { return String(n).padStart(2, '0'); }

export function hhmm(epochSec) {
  const d = new Date(epochSec * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const hh = Math.floor(sec / 3600);
  const mm = Math.floor((sec % 3600) / 60);
  const ss = sec % 60;
  return hh > 0 ? `${hh}:${pad(mm)}:${pad(ss)}` : `${mm}:${pad(ss)}`;
}

export function formatDate(epochSec) {
  return new Date(epochSec * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Cor de fundo estável para itens sem imagem. */
export function colorFor(text) {
  let hash = 0;
  for (const ch of text || '') hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  const hues = [350, 280, 95, 30, 200, 160, 230, 15];
  return `hsl(${hues[Math.abs(hash) % hues.length]} 55% 28%)`;
}

/** Imagem com fallback (cor + iniciais) quando falta ou não carrega. */
export function art(src, title, cls = '') {
  const box = h('div', { class: 'art ' + cls, style: { background: `linear-gradient(160deg, ${colorFor(title)}, #111)` } },
    h('span', { class: 'art-fallback' }, title || ''));
  if (src && /^https?:\/\//i.test(src)) {
    const img = h('img', { loading: 'lazy', decoding: 'async', alt: '', referrerpolicy: 'no-referrer' });
    img.addEventListener('load', () => box.classList.add('loaded'));
    img.addEventListener('error', () => img.remove());
    img.src = src;
    box.appendChild(img);
  }
  return box;
}

let toastTimer;
export function toast(message) {
  let el = document.getElementById('toast');
  if (!el) {
    el = h('div', { id: 'toast', role: 'status' });
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

export function spinner(text) {
  return h('div', { class: 'loading' }, h('div', { class: 'spinner' }), text ? h('div', { class: 'loading-text' }, text) : null);
}

export function errorBox(message, onRetry) {
  return h('div', { class: 'error-box' },
    icon('error', 40),
    h('div', { class: 'error-text' }, message),
    onRetry ? h('button', { class: 'btn', onclick: onRetry }, icon('refresh', 20), 'Tentar de novo') : null);
}

export function emptyBox(message, iconName = 'info') {
  return h('div', { class: 'empty-box' }, icon(iconName, 40), h('div', null, message));
}

/**
 * Renderiza uma lista grande aos poucos (blocos de `chunk` itens), carregando mais ao rolar.
 * Evita travar com catálogos de milhares de itens.
 */
export function renderChunked(container, items, renderItem, chunk = 120, scrollRoot = null) {
  let index = 0;
  const sentinel = h('div', { class: 'sentinel' });
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) more();
  }, { root: scrollRoot, rootMargin: '900px' });
  function more() {
    const end = Math.min(items.length, index + chunk);
    const frag = document.createDocumentFragment();
    for (; index < end; index++) frag.appendChild(renderItem(items[index], index));
    container.insertBefore(frag, sentinel);
    if (index >= items.length) { observer.disconnect(); sentinel.remove(); }
  }
  container.appendChild(sentinel);
  more();
  observer.observe(sentinel);
  return { disconnect: () => observer.disconnect(), renderUpTo(i) { while (index <= i && index < items.length) more(); } };
}

/** Pergunta de confirmação dentro do app (funciona com mouse e com controle remoto). */
export function confirmDialog(message, { ok = 'Confirmar', cancel = 'Cancelar', danger = false } = {}) {
  return new Promise((resolve) => {
    const prev = document.activeElement;
    const done = (v) => {
      window.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      if (prev && prev.isConnected) try { prev.focus({ preventScroll: true }); } catch (e) { /* ok */ }
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); done(false); }
    };
    const okBtn = h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => done(true) }, ok);
    const cancelBtn = h('button', { class: 'btn ghost', onclick: () => done(false) }, cancel);
    const backdrop = h('div', { class: 'dialog-backdrop', onclick: (e) => { if (e.target === backdrop) done(false); } },
      h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' },
        h('div', { class: 'dialog-text' }, message),
        h('div', { class: 'dialog-actions' }, cancelBtn, okBtn)));
    window.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    cancelBtn.focus();
  });
}

/** Está rodando numa TV (controle remoto)? */
export const isTV = () => document.body.classList.contains('tv');

/** Está rodando num celular (toque)? */
export const isPhone = () => document.body.classList.contains('phone');
