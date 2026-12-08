// Estrutura principal: login, menu lateral e navegação entre telas.
import { h, icon, logo, clear, confirmDialog, isTV } from './util.js';
import { configureMedia } from './engine.js';
import { playIntro } from './intro.js';
import { enableTvNav, focusFirst, focusEl } from './tv-nav.js';
import * as store from './store.js';
import * as api from './api.js';
import { isPlayerOpen } from './player.js';
import { loginView } from './views/login.js';
import { homeView } from './views/home.js';
import { liveView } from './views/live.js';
import { guideView } from './views/guide.js';
import { catalogView } from './views/catalog.js';
import { movieDetailsView, seriesDetailsView } from './views/details.js';
import { searchView } from './views/search.js';
import { favoritesView } from './views/favorites.js';
import { accountView } from './views/account.js';

const SECTIONS = [
  { id: 'search', label: 'Buscar', icon: 'search', view: searchView },
  { id: 'home', label: 'Início', icon: 'home', view: homeView },
  { id: 'live', label: 'Ao vivo', icon: 'live', view: liveView },
  { id: 'guide', label: 'Guia de TV', short: 'Guia', icon: 'guide', view: guideView },
  { id: 'movies', label: 'Filmes', icon: 'movie', view: (nav) => catalogView(nav, 'movies') },
  { id: 'series', label: 'Séries', icon: 'series', view: (nav) => catalogView(nav, 'series') },
  { id: 'favorites', label: 'Minha Lista', short: 'Lista', icon: 'heart', view: favoritesView },
  { id: 'account', label: 'Conta', icon: 'account', view: accountView, bottom: true },
];

const appEl = document.getElementById('app');
let shell = null;

/** Uma tela: { el, destroy?(), onShow?(), onHide?() } */
class Shell {
  constructor() {
    this.section = null;
    this.sectionView = null;
    this.stack = [];
    this.nav = {
      go: (id) => this.go(id),
      back: () => this.back(),
      openMovie: (id) => this.push(movieDetailsView(this.nav, id)),
      openSeries: (id) => this.push(seriesDetailsView(this.nav, id)),
      logout: () => { api.logout(); showLogin(); },
      reload: () => this.go(this.section, true),
    };
    this.sidebar = h('nav', { class: 'sidebar' },
      h('div', { class: 'sidebar-drag' }),
      h('button', { class: 'sidebar-logo', title: 'Início', onclick: () => this.go('home') }, logo(52)),
      this.navTop = h('div', { class: 'nav-items' }),
      h('div', { class: 'nav-spacer' }),
      this.navBottom = h('div', { class: 'nav-items' }));
    this.buttons = {};
    for (const s of SECTIONS) {
      const b = h('button', { class: 'nav-item', title: s.label, 'aria-label': s.label, onclick: () => this.go(s.id) },
        icon(s.icon, 26), h('span', { class: 'nav-label' }, s.label), h('span', { class: 'nav-short' }, s.short || s.label));
      this.buttons[s.id] = b;
      (s.bottom ? this.navBottom : this.navTop).appendChild(b);
    }
    this.main = h('main', { class: 'main' });
    this.el = h('div', { class: 'shell' }, this.sidebar, this.main);
    this.keyHandler = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keyHandler);
  }

  go(id, force = false) {
    if (id === this.section && !force) {
      if (this.stack.length) while (this.stack.length) this.pop();
      else if (this.sectionView && this.sectionView.onReselect) this.sectionView.onReselect();
      return;
    }
    while (this.stack.length) this.pop();
    if (this.sectionView) {
      this.sectionView.destroy && this.sectionView.destroy();
      this.sectionView.el.remove();
    }
    this.section = id;
    Object.entries(this.buttons).forEach(([k, b]) => b.classList.toggle('active', k === id));
    const def = SECTIONS.find((s) => s.id === id);
    this.sectionView = def.view(this.nav);
    this.sectionView.el.classList.add('page-root');
    this.main.appendChild(this.sectionView.el);
    this.sectionView.onShow && this.sectionView.onShow();
  }

  push(view) {
    const top = this.stack.length ? this.stack[this.stack.length - 1] : this.sectionView;
    view.returnFocus = document.activeElement;
    if (top) { top.el.classList.add('covered'); top.onHide && top.onHide(); }
    view.el.classList.add('page-root', 'page-detail');
    this.stack.push(view);
    this.main.appendChild(view.el);
    view.el.scrollTop = 0;
    view.onShow && view.onShow();
    if (isTV()) autoFocus(view.el);
  }

  pop() {
    const v = this.stack.pop();
    if (!v) return;
    v.destroy && v.destroy();
    v.el.remove();
    const top = this.stack.length ? this.stack[this.stack.length - 1] : this.sectionView;
    if (top) { top.el.classList.remove('covered'); top.onShow && top.onShow(); }
    if (isTV()) {
      const r = v.returnFocus;
      if (r && r.isConnected && top && top.el.contains(r)) focusEl(r);
      else if (top) autoFocus(top.el);
    }
  }

  back() {
    if (this.stack.length) this.pop();
  }

  onKey(e) {
    if (isPlayerOpen()) return;
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      this.go('search');
      return;
    }
    if (typing && !(isTV() && e.key === 'Escape')) return;
    if ((e.key === 'Escape' || e.key === 'Backspace') && this.stack.length) {
      e.preventDefault();
      this.back();
    } else if (e.key === 'Escape' && isTV() && !document.querySelector('.dialog-backdrop')) {
      // Botão Voltar do controle na tela principal: menu lateral > Início > sair do app.
      e.preventDefault();
      const a = document.activeElement;
      if (this.section !== 'home') {
        this.go('home');
        focusEl(this.buttons.home);
      } else if (!(a && a.closest('.sidebar'))) {
        focusEl(this.buttons.home);
      } else {
        confirmDialog('Sair do Click TV?', { ok: 'Sair' }).then((yes) => { if (yes) window.native.exit && window.native.exit(); });
      }
    }
  }

  destroy() {
    window.removeEventListener('keydown', this.keyHandler);
    while (this.stack.length) this.pop();
    if (this.sectionView && this.sectionView.destroy) this.sectionView.destroy();
  }
}

function showLogin() {
  if (shell) { shell.destroy(); shell = null; }
  const view = loginView(() => showShell());
  clear(appEl).appendChild(view.el);
  view.onShow && view.onShow();
}

function showShell() {
  shell = new Shell();
  clear(appEl).appendChild(shell.el);
  shell.go('home');
  if (isTV()) autoFocus(shell.main);
}

/**
 * TV: põe o foco no primeiro item da tela assim que ele aparecer (as telas carregam aos poucos).
 * Desiste se a pessoa já mexeu o foco para outro lugar.
 */
function autoFocus(container) {
  const start = document.activeElement;
  const tryFocus = () => {
    const a = document.activeElement;
    if (a && a !== start && a !== document.body && !container.contains(a) && a.isConnected) return true; // já mexeu
    if (a && container.contains(a) && a !== container) return true;
    const el = container.querySelector('button:not([disabled]), [tabindex="0"]');
    if (!el || el.closest('.hidden')) return false;
    focusFirst(container);
    return container.contains(document.activeElement);
  };
  let pending = null;
  const mo = new MutationObserver(() => {
    clearTimeout(pending);
    // espera a tela "assentar" antes de escolher o item
    pending = setTimeout(() => { if (tryFocus()) { mo.disconnect(); clearTimeout(t); } }, 250);
  });
  mo.observe(container, { childList: true, subtree: true });
  const t = setTimeout(() => mo.disconnect(), 8000);
  pending = setTimeout(() => { if (tryFocus()) { mo.disconnect(); clearTimeout(t); } }, 250);
}

async function start() {
  // Abertura animada por cima enquanto o app carrega por trás (testes automáticos pulam).
  if (!/[?&]nointro/.test(location.search) && !window.__CLICKTV_NO_INTRO) playIntro();
  await store.initStore();
  const info = await window.native.info();
  configureMedia(info);
  document.body.classList.add(`platform-${info.platform}`);
  if (info.phone) document.body.classList.add('phone');
  if (info.tv) {
    document.body.classList.add('tv');
    enableTvNav();
  }
  window.native.onFullscreen((on) => document.body.classList.toggle('fullscreen', on));
  if (api.restoreSession()) showShell();
  else showLogin();
}

window.addEventListener('unhandledrejection', (e) => {
  if (e.reason instanceof api.AuthError) {
    // Sessão inválida (senha trocada / assinatura vencida): volta ao login.
    showLogin();
  }
});

start();
