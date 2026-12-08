// Player em tela cheia (canais, filmes e episódios), com menu de áudio, legendas, formato e velocidade.
import { h, icon, clear, formatTime, hhmm, art, toast, isTV, isPhone } from './util.js';
import { Engine } from './engine.js';
import { focusFirst } from './tv-nav.js';
import * as store from './store.js';
import * as api from './api.js';

export const FORMATS = [
  { id: 0, label: 'Original' },
  { id: 1, label: 'Preencher a tela' },
  { id: 2, label: 'Esticar' },
  { id: 3, label: '16:9' },
  { id: 4, label: '4:3' },
];
const SUB_SIZES = [
  { id: 0.75, label: 'Pequena' },
  { id: 1, label: 'Normal' },
  { id: 1.3, label: 'Grande' },
  { id: 1.7, label: 'Muito grande' },
];
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Aplica o formato de tela escolhido ao vídeo dentro do palco. */
export function applyFormat(stage, video, mode) {
  const ratio = mode === 3 ? 16 / 9 : mode === 4 ? 4 / 3 : null;
  if (!ratio) {
    video.style.width = '100%';
    video.style.height = '100%';
    video.style.objectFit = mode === 1 ? 'cover' : mode === 2 ? 'fill' : 'contain';
    return;
  }
  const W = stage.clientWidth;
  const H = stage.clientHeight;
  let w = W;
  let hh = W / ratio;
  if (hh > H) { hh = H; w = H * ratio; }
  video.style.width = `${Math.round(w)}px`;
  video.style.height = `${Math.round(hh)}px`;
  video.style.objectFit = 'fill';
}

export function applySubtitleSize(video, scale) {
  video.style.setProperty('--cue-scale', String(scale));
}

let current = null;

export const isPlayerOpen = () => !!current;

/**
 * Abre o player.
 * item: { kind: 'LIVE'|'MOVIE'|'EPISODE', id, title, subtitle, url, image, seriesId, channelNumber, startSec }
 */
export function openPlayer(queue, index = 0, { onClose } = {}) {
  if (current) current.close(true);
  current = new Player(queue, index, onClose);
  return current;
}

class Player {
  constructor(queue, index, onClose) {
    this.queue = queue;
    this.index = index;
    this.onClose = onClose;
    this.prefs = store.playerPrefs();
    this.lastSave = 0;
    this.hideTimer = null;
    this.menuOpen = false;
    this.listOpen = false;
    this.numberBuffer = '';
    this.prevFocus = document.activeElement;
    this.build();
    this.engine = new Engine(this.video, {
      onError: (msg) => this.showError(msg),
      onTracks: () => this.applyTrackPrefs(),
      onReconnect: () => { this.hideError(); toast('Reconectando o canal…'); },
    });
    this.keyHandler = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keyHandler, true);
    this.resizeObs = new ResizeObserver(() => applyFormat(this.stage, this.video, this.prefs.format));
    this.resizeObs.observe(this.stage);
    this.fsUnsub = (on) => this.updateFsIcon(on);
    window.native.onFullscreen(this.fsUnsub);
    this.play(index);
    this.poke();
  }

  get item() { return this.queue[this.index]; }
  get isLive() { return this.item.kind === 'LIVE'; }

  build() {
    this.video = h('video', { class: 'player-video', playsinline: true, preload: 'auto' });
    this.video.volume = this.prefs.volume;
    this.video.muted = this.prefs.muted;
    applySubtitleSize(this.video, this.prefs.subtitleSize);
    this.stage = h('div', { class: 'player-stage' }, this.video);

    this.spinner = h('div', { class: 'player-spinner' }, h('div', { class: 'spinner big' }));
    this.errorEl = h('div', { class: 'player-error hidden' });
    this.centerPlay = h('button', { class: 'center-play hidden', 'aria-label': 'Reproduzir', onclick: () => this.togglePlay() }, icon('play', 54));

    this.titleEl = h('div', { class: 'p-title' });
    this.subtitleEl = h('div', { class: 'p-subtitle' });
    const top = h('div', { class: 'p-top' },
      h('button', { class: 'icon-btn', title: 'Voltar (Esc)', onclick: () => this.close() }, icon('back', 28)),
      h('div', { class: 'p-titles' }, this.titleEl, this.subtitleEl),
      this.liveBadge = h('span', { class: 'live-badge hidden' }, 'AO VIVO'));

    // Barra de progresso (filmes/episódios)
    this.bufferBar = h('div', { class: 'seek-buffer' });
    this.playedBar = h('div', { class: 'seek-played' });
    this.seekThumb = h('div', { class: 'seek-thumb' });
    this.seekHover = h('div', { class: 'seek-hover hidden' });
    this.seek = h('div', { class: 'seek' }, h('div', { class: 'seek-track' }, this.bufferBar, this.playedBar), this.seekThumb, this.seekHover);
    this.timeCur = h('span', { class: 'time time-cur' }, '0:00');
    this.timeDur = h('span', { class: 'time time-dur dim' }, '0:00');
    this.seekRow = h('div', { class: 'seek-row' }, this.timeCur, this.seek, this.timeDur);
    this.bindSeek();

    this.playBtn = h('button', { class: 'icon-btn', title: 'Reproduzir/Pausar (espaço)', onclick: () => this.togglePlay() }, icon('pause', 32));
    this.rewBtn = h('button', { class: 'icon-btn', title: 'Voltar 10 s (←)', onclick: () => this.skip(-10) }, icon('rewind', 28));
    this.fwdBtn = h('button', { class: 'icon-btn', title: 'Avançar 10 s (→)', onclick: () => this.skip(10) }, icon('forward', 28));
    this.prevChBtn = h('button', { class: 'icon-btn', title: 'Canal anterior (↓)', onclick: () => this.step(-1) }, icon('prev', 28));
    this.nextChBtn = h('button', { class: 'icon-btn', title: 'Próximo canal (↑)', onclick: () => this.step(1) }, icon('next', 28));
    this.nextEpBtn = h('button', { class: 'btn small ghost', onclick: () => this.step(1) }, icon('next', 20), 'Próximo episódio');
    this.liveEdgeBtn = h('button', { class: 'btn small ghost hidden', onclick: () => { this.engine.seekToLiveEdge(); this.video.play(); } }, 'Voltar ao vivo');

    this.muteBtn = h('button', { class: 'icon-btn', title: 'Mudo (M)', onclick: () => this.toggleMute() }, icon('volume', 26));
    this.volume = h('input', { type: 'range', min: 0, max: 1, step: 0.05, class: 'volume', 'aria-label': 'Volume' });
    this.volume.value = this.prefs.muted ? 0 : this.prefs.volume;
    this.volume.addEventListener('input', () => {
      this.video.volume = Number(this.volume.value);
      this.video.muted = Number(this.volume.value) === 0;
      this.saveVolume();
    });
    this.listBtn = h('button', { class: 'icon-btn', title: 'Lista de canais (L)', onclick: () => this.toggleList() }, icon('list', 26));
    this.optBtn = h('button', { class: 'icon-btn', title: 'Áudio, legendas, formato da tela (O)', onclick: () => this.toggleMenu() }, icon('settings', 26));
    this.fsBtn = h('button', { class: 'icon-btn p-fs', title: 'Tela cheia (F)', onclick: () => window.native.setFullscreen() }, icon('fullscreen', 28));

    this.tvHint = h('div', { class: 'p-tvhint' });
    const bottom = h('div', { class: 'p-bottom' },
      this.seekRow,
      this.tvHint,
      this.liveInfo = h('div', { class: 'p-live-info hidden' }),
      h('div', { class: 'p-controls' },
        h('div', { class: 'p-group' }, this.playBtn, this.rewBtn, this.fwdBtn, this.prevChBtn, this.nextChBtn,
          h('div', { class: 'p-volume' }, this.muteBtn, this.volume)),
        h('div', { class: 'p-group' }, this.liveEdgeBtn, this.nextEpBtn, this.listBtn, this.optBtn, this.fsBtn)));

    this.menu = h('div', { class: 'p-menu hidden' });
    this.channelList = h('div', { class: 'p-list hidden' });
    this.banner = h('div', { class: 'p-banner hidden' });
    this.numberEl = h('div', { class: 'p-number hidden' });
    this.nextOverlay = h('div', { class: 'p-next hidden' });

    this.root = h('div', { class: 'player', tabindex: '-1' },
      this.stage, this.spinner, this.centerPlay, this.errorEl,
      h('div', { class: 'p-shade' }), top, bottom, this.banner, this.numberEl, this.nextOverlay, this.channelList, this.menu);

    this.root.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') this.poke(); });
    this.stage.addEventListener('click', () => {
      if (this.menuOpen) this.toggleMenu(false);
      else if (this.listOpen) this.toggleList(false);
      else if (isPhone()) {
        // Celular: tocar no vídeo mostra/esconde os controles (pausar é no botão).
        if (this.root.classList.contains('ui') && !this.video.paused) { clearTimeout(this.hideTimer); this.root.classList.remove('ui'); } else this.poke();
      } else this.togglePlay();
    });
    this.stage.addEventListener('dblclick', () => window.native.setFullscreen());

    const v = this.video;
    v.addEventListener('waiting', () => this.spinner.classList.remove('hidden'));
    v.addEventListener('playing', () => {
      this.spinner.classList.add('hidden');
      if (!this.errorEl.classList.contains('hidden')) {
        this.errorEl.classList.add('hidden');
        if (this.errorEl.contains(document.activeElement)) this.root.focus();
      }
    });
    v.addEventListener('canplay', () => this.spinner.classList.add('hidden'));
    v.addEventListener('play', () => this.updatePlayIcon());
    v.addEventListener('pause', () => { this.updatePlayIcon(); this.poke(); });
    v.addEventListener('timeupdate', () => this.onTime());
    v.addEventListener('progress', () => this.onTime());
    v.addEventListener('durationchange', () => this.onTime());
    v.addEventListener('ended', () => this.onEnded());
    v.addEventListener('volumechange', () => this.updateMuteIcon());

    document.body.appendChild(this.root);
    document.body.classList.add('playing');
    this.root.focus();
  }

  // ---------------- Reprodução ----------------

  play(index) {
    this.saveProgress();
    this.index = index;
    const it = this.item;
    this.errorEl.classList.add('hidden');
    this.spinner.classList.remove('hidden');
    this.nextOverlay.classList.add('hidden');
    clearInterval(this.nextTimer);
    if (this.errorEl.contains(document.activeElement) || this.nextOverlay.contains(document.activeElement)) this.root.focus();
    this.titleEl.textContent = it.kind === 'LIVE' && it.channelNumber ? `${it.channelNumber}  ${it.title}` : it.title;
    this.subtitleEl.textContent = it.subtitle || '';
    this.root.classList.toggle('live', this.isLive);
    this.liveBadge.classList.toggle('hidden', !this.isLive);
    this.seekRow.classList.toggle('hidden', this.isLive);
    this.rewBtn.classList.toggle('hidden', this.isLive);
    this.fwdBtn.classList.toggle('hidden', this.isLive);
    this.prevChBtn.classList.toggle('hidden', !this.isLive || this.queue.length < 2);
    this.nextChBtn.classList.toggle('hidden', !this.isLive || this.queue.length < 2);
    this.listBtn.classList.toggle('hidden', !this.isLive || this.queue.length < 2);
    this.nextEpBtn.classList.toggle('hidden', it.kind !== 'EPISODE' || index >= this.queue.length - 1);
    this.liveInfo.classList.toggle('hidden', !this.isLive);
    this.liveEdgeBtn.classList.add('hidden');
    this.tvHint.textContent = this.isLive
      ? `▲▼ trocar de canal${this.queue.length > 1 ? '  ·  ▶ lista de canais' : ''}  ·  ◀ áudio e formato  ·  OK informações`
      : 'OK pausar  ·  ◀▶ voltar/avançar 10 s  ·  ▼ áudio, legendas e formato';
    this.video.playbackRate = 1;
    this.tracksApplied = false;
    this.engine.load(it.url, { live: this.isLive, startSec: it.startSec || 0 });
    applyFormat(this.stage, this.video, this.prefs.format);
    if (this.isLive) {
      store.pushRecentChannel(it.id);
      this.loadEpg(it);
    }
    if (this.menuOpen) this.renderMenu();
    if (this.listOpen) this.renderList();
  }

  async loadEpg(it) {
    clear(this.liveInfo);
    clear(this.banner);
    const head = h('div', { class: 'p-banner-head' },
      it.image ? art(it.image, it.title, 'p-banner-logo') : null,
      h('div', null,
        h('div', { class: 'p-banner-ch' }, it.channelNumber ? `${it.channelNumber} · ${it.title}` : it.title),
        h('div', { class: 'p-banner-now dim' }, 'Carregando programação...')));
    this.banner.appendChild(head);
    this.showBanner();
    let epg = [];
    try { epg = await api.shortEpg(it.id, 2); } catch {}
    if (this.item !== it) return;
    const now = epg[0];
    const next = epg[1];
    const nowEl = head.querySelector('.p-banner-now');
    if (now) {
      nowEl.classList.remove('dim');
      nowEl.textContent = `Agora: ${now.title}  (${hhmm(now.start)} – ${hhmm(now.end)})`;
      const pct = Math.max(0, Math.min(1, (Date.now() / 1000 - now.start) / (now.end - now.start)));
      this.banner.appendChild(h('div', { class: 'progress thin' }, h('div', { style: { width: `${pct * 100}%` } })));
      if (next) this.banner.appendChild(h('div', { class: 'p-banner-next' }, `A seguir: ${hhmm(next.start)} ${next.title}`));
      this.liveInfo.append(h('div', { class: 'p-now' }, h('span', { class: 'accent' }, 'Agora '), now.title, h('span', { class: 'dim' }, `  ${hhmm(now.start)} – ${hhmm(now.end)}`)));
      if (next) this.liveInfo.append(h('div', { class: 'p-next-prog dim' }, `A seguir: ${hhmm(next.start)} ${next.title}`));
    } else {
      nowEl.textContent = 'Programação indisponível para este canal.';
    }
  }

  showBanner() {
    this.banner.classList.remove('hidden');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => this.banner.classList.add('hidden'), 5000);
  }

  showError(msg) {
    this.spinner.classList.add('hidden');
    clear(this.errorEl).append(
      icon('error', 44),
      h('div', { class: 'player-error-text' }, msg),
      h('div', { class: 'row gap' },
        h('button', { class: 'btn', onclick: () => this.play(this.index) }, icon('refresh', 20), 'Tentar de novo'),
        this.isLive && store.liveFormat() === 'ts'
          ? h('button', { class: 'btn ghost', onclick: () => { store.setLiveFormat('m3u8'); this.requeueFormat('m3u8'); } }, 'Usar formato HLS')
          : null,
        h('button', { class: 'btn ghost', onclick: () => this.close() }, 'Fechar')));
    this.errorEl.classList.remove('hidden');
    if (isTV()) { const b = this.errorEl.querySelector('button'); if (b) b.focus(); }
    this.poke();
  }

  hideError() {
    this.errorEl.classList.add('hidden');
    this.spinner.classList.remove('hidden');
  }

  requeueFormat(fmt) {
    this.queue = this.queue.map((q) => (q.kind === 'LIVE' ? { ...q, url: api.liveUrl(q.id, fmt) } : q));
    toast('Formato dos canais alterado para HLS (.m3u8)');
    this.play(this.index);
  }

  togglePlay() {
    const v = this.video;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
      if (this.isLive) this.liveEdgeBtn.classList.remove('hidden');
    }
    this.poke();
  }

  skip(sec) {
    if (this.isLive) return;
    const e = this.engine;
    if (!isFinite(e.duration)) return;
    e.seekTo(Math.max(0, Math.min(e.duration - 1, e.currentTime + sec)));
    this.poke();
  }

  step(delta) {
    let n = this.index + delta;
    if (this.isLive) n = (n + this.queue.length) % this.queue.length; // canais dão a volta na lista
    if (n < 0 || n >= this.queue.length) return;
    this.play(n);
    this.poke();
  }

  toggleMute() {
    const v = this.video;
    if (v.muted || v.volume === 0) {
      v.muted = false;
      if (v.volume === 0) v.volume = 0.5;
    } else v.muted = true;
    this.volume.value = v.muted ? 0 : v.volume;
    this.saveVolume();
    this.poke();
  }

  changeVolume(delta) {
    const v = this.video;
    v.muted = false;
    v.volume = Math.max(0, Math.min(1, Math.round((v.volume + delta) * 20) / 20));
    this.volume.value = v.volume;
    this.saveVolume();
    toast(`Volume ${Math.round(v.volume * 100)}%`);
  }

  saveVolume() {
    this.prefs.volume = this.video.volume;
    this.prefs.muted = this.video.muted;
    store.updatePlayerPrefs({ volume: this.video.volume, muted: this.video.muted });
  }

  updatePlayIcon() {
    const paused = this.video.paused;
    clear(this.playBtn).appendChild(icon(paused ? 'play' : 'pause', 32));
    this.centerPlay.classList.toggle('hidden', !paused || !this.errorEl.classList.contains('hidden'));
  }

  updateMuteIcon() {
    clear(this.muteBtn).appendChild(icon(this.video.muted || this.video.volume === 0 ? 'volumeOff' : 'volume', 26));
  }

  updateFsIcon(on) {
    clear(this.fsBtn).appendChild(icon(on ? 'fullscreenExit' : 'fullscreen', 28));
  }

  onTime() {
    if (this.isLive) return;
    const e = this.engine;
    const d = e.duration;
    if (!isFinite(d) || d <= 0) return;
    const c = e.currentTime;
    this.timeCur.textContent = formatTime(c);
    this.timeDur.textContent = formatTime(d);
    if (!this.dragging) {
      this.playedBar.style.width = `${(c / d) * 100}%`;
      this.seekThumb.style.left = `${(c / d) * 100}%`;
    }
    this.bufferBar.style.width = `${Math.min(100, (e.bufferedEnd() / d) * 100)}%`;
    if (Date.now() - this.lastSave > 10000) this.saveProgress();
  }

  bindSeek() {
    const pos = (e) => {
      const r = this.seek.getBoundingClientRect();
      return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    };
    this.seek.addEventListener('mousemove', (e) => {
      const d = this.engine.duration;
      if (!isFinite(d)) return;
      const p = pos(e);
      this.seekHover.textContent = formatTime(p * d);
      this.seekHover.style.left = `${p * 100}%`;
      this.seekHover.classList.remove('hidden');
    });
    this.seek.addEventListener('mouseleave', () => this.seekHover.classList.add('hidden'));
    this.seek.addEventListener('pointerdown', (e) => {
      const d = this.engine.duration;
      if (!isFinite(d)) return;
      this.dragging = true;
      const moveTo = (ev) => {
        const p = pos(ev);
        this.playedBar.style.width = `${p * 100}%`;
        this.seekThumb.style.left = `${p * 100}%`;
        this.timeCur.textContent = formatTime(p * d);
        return p;
      };
      moveTo(e);
      // Eventos de "ponteiro": funcionam com mouse e com o dedo (celular).
      const move = (ev) => { moveTo(ev); this.poke(); };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        this.dragging = false;
        this.engine.seekTo(moveTo(ev) * d);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
  }

  onEnded() {
    if (this.isLive) return;
    const it = this.item;
    store.removeProgress(it.kind, it.id);
    if (it.kind === 'EPISODE') store.markWatched(`EPISODE:${it.id}`);
    this.ended = true;
    if (it.kind === 'EPISODE' && this.index < this.queue.length - 1) {
      const nxt = this.queue[this.index + 1];
      let left = 8;
      const label = h('span', null, `Assistir agora (${left})`);
      const watchBtn = h('button', { class: 'btn', onclick: () => this.step(1) }, icon('play', 20), label);
      const render = () => { label.textContent = `Assistir agora (${left})`; };
      clear(this.nextOverlay).append(
        h('div', { class: 'p-next-label' }, 'Próximo episódio'),
        h('div', { class: 'p-next-title' }, nxt.subtitle || nxt.title),
        h('div', { class: 'row gap' },
          watchBtn,
          h('button', { class: 'btn ghost', onclick: () => { clearInterval(this.nextTimer); this.nextOverlay.classList.add('hidden'); this.root.focus(); } }, 'Cancelar')));
      this.nextOverlay.classList.remove('hidden');
      if (isTV()) watchBtn.focus();
      clearInterval(this.nextTimer);
      this.nextTimer = setInterval(() => {
        left--;
        if (left <= 0) { clearInterval(this.nextTimer); this.step(1); } else render();
      }, 1000);
    }
  }

  saveProgress() {
    const it = this.item;
    if (!it || it.kind === 'LIVE' || this.ended) { this.ended = false; return; }
    const d = this.engine.duration;
    const c = this.engine.currentTime;
    if (!isFinite(d) || d <= 0) return;
    this.lastSave = Date.now();
    if (c < 15) return;
    if (c / d > 0.95) {
      store.removeProgress(it.kind, it.id);
      if (it.kind === 'EPISODE') store.markWatched(`EPISODE:${it.id}`);
      return;
    }
    store.saveProgress({
      kind: it.kind, id: it.id, title: it.title, image: it.image || null,
      positionMs: Math.floor(c * 1000), durationMs: Math.floor(d * 1000),
      seriesId: it.seriesId || null, subtitle: it.subtitle || null,
    });
  }

  // ---------------- Faixas: aplica preferências salvas ----------------

  applyTrackPrefs() {
    const p = this.prefs;
    const audios = this.engine.audioTracks();
    if (p.audioLanguage && audios.length > 1) {
      const want = audios.find((a) => (a.language || '').toLowerCase() === p.audioLanguage);
      if (want && !want.active) this.engine.setAudioTrack(want.id);
    }
    const texts = this.engine.textTracks();
    if (texts.length) {
      if (p.subtitlesOn === false) this.engine.setTextTrack(-1);
      else if (p.textLanguage) {
        const want = texts.find((t) => (t.language || '').toLowerCase() === p.textLanguage);
        if (want) this.engine.setTextTrack(want.id);
      } else if (p.subtitlesOn !== true) {
        this.engine.setTextTrack(-1);
      }
    }
    if (this.menuOpen) this.renderMenu();
  }

  // ---------------- Menu de opções ----------------

  toggleMenu(force) {
    this.menuOpen = force === undefined ? !this.menuOpen : force;
    if (this.menuOpen) this.toggleList(false);
    this.menu.classList.toggle('hidden', !this.menuOpen);
    if (this.menuOpen) {
      this.renderMenu();
      if (isTV()) {
        const first = this.menu.querySelector('.p-menu-item.active:not([disabled])') || this.menu.querySelector('.p-menu-item:not([disabled])');
        if (first) { first.focus(); first.scrollIntoView({ block: 'nearest' }); }
      }
    } else if (this.menu.contains(document.activeElement)) this.root.focus();
    this.poke();
  }

  renderMenu() {
    const sections = [];
    const audios = this.engine.audioTracks();
    sections.push({
      title: 'Áudio',
      items: audios.length
        ? audios.map((a) => ({
          label: a.label, active: a.active,
          select: () => { this.engine.setAudioTrack(a.id); store.updatePlayerPrefs({ audioLanguage: (a.language || '').toLowerCase() || null }); this.prefs = store.playerPrefs(); },
        }))
        : [{ label: 'Faixa padrão', active: true, disabled: true }],
    });
    const texts = this.engine.textTracks();
    sections.push({
      title: 'Legendas',
      items: [
        { label: 'Desativadas', active: !texts.some((t) => t.active),
          select: () => { this.engine.setTextTrack(-1); store.updatePlayerPrefs({ subtitlesOn: false }); this.prefs = store.playerPrefs(); } },
        ...texts.map((t) => ({
          label: t.label, active: t.active,
          select: () => { this.engine.setTextTrack(t.id); store.updatePlayerPrefs({ subtitlesOn: true, textLanguage: (t.language || '').toLowerCase() || null }); this.prefs = store.playerPrefs(); },
        })),
        ...(texts.length ? [] : [{ label: 'Nenhuma legenda neste vídeo', disabled: true, note: true }]),
      ],
    });
    if (texts.length) {
      sections.push({
        title: 'Tamanho da legenda',
        items: SUB_SIZES.map((s) => ({
          label: s.label, active: this.prefs.subtitleSize === s.id,
          select: () => { applySubtitleSize(this.video, s.id); store.updatePlayerPrefs({ subtitleSize: s.id }); this.prefs = store.playerPrefs(); },
        })),
      });
    }
    sections.push({
      title: 'Formato da tela',
      items: FORMATS.map((f) => ({
        label: f.label, active: this.prefs.format === f.id,
        select: () => { store.updatePlayerPrefs({ format: f.id }); this.prefs = store.playerPrefs(); applyFormat(this.stage, this.video, f.id); },
      })),
    });
    const levels = this.engine.levels();
    if (levels.length) {
      sections.push({ title: 'Qualidade', items: levels.map((l) => ({ label: l.label, active: l.active, select: () => this.engine.setLevel(l.id) })) });
    }
    if (!this.isLive) {
      sections.push({
        title: 'Velocidade',
        items: SPEEDS.map((s) => ({
          label: s === 1 ? 'Normal' : `${String(s).replace('.', ',')}x`, active: this.video.playbackRate === s,
          select: () => { this.video.playbackRate = s; },
        })),
      });
    }
    const scroll = this.menu.querySelector('.p-menu-body');
    const top = scroll ? scroll.scrollTop : 0;
    const focusIdx = [...this.menu.querySelectorAll('.p-menu-item, .icon-btn')].indexOf(document.activeElement);
    clear(this.menu).append(
      h('div', { class: 'p-menu-head' }, h('span', null, 'Opções'),
        h('button', { class: 'icon-btn', title: 'Fechar', onclick: () => this.toggleMenu(false) }, icon('close', 24))),
      h('div', { class: 'p-menu-body' }, sections.map((s) => h('div', { class: 'p-menu-section' },
        h('div', { class: 'p-menu-title' }, s.title),
        s.items.map((it) => h('button', {
          class: `p-menu-item${it.active ? ' active' : ''}${it.note ? ' note' : ''}`,
          disabled: it.disabled,
          onclick: () => { if (it.select) { it.select(); this.renderMenu(); } },
        }, h('span', { class: 'p-check' }, it.active ? icon('check', 20) : null), it.label))))));
    this.menu.querySelector('.p-menu-body').scrollTop = top;
    if (focusIdx >= 0) {
      const again = this.menu.querySelectorAll('.p-menu-item, .icon-btn')[focusIdx];
      if (again) again.focus({ preventScroll: true });
    }
  }

  // ---------------- Lista de canais ----------------

  toggleList(force) {
    if (!this.isLive || this.queue.length < 2) { this.listOpen = false; this.channelList.classList.add('hidden'); return; }
    this.listOpen = force === undefined ? !this.listOpen : force;
    if (this.listOpen) { this.menuOpen = false; this.menu.classList.add('hidden'); }
    this.channelList.classList.toggle('hidden', !this.listOpen);
    if (this.listOpen) {
      this.renderList();
      if (isTV()) {
        const active = this.channelList.querySelector('.p-list-item.active') || this.channelList.querySelector('.p-list-item');
        if (active) active.focus({ preventScroll: true });
      }
    } else if (this.channelList.contains(document.activeElement)) this.root.focus();
    this.poke();
  }

  renderList() {
    const filter = h('input', { class: 'input small', placeholder: 'Filtrar canais...', type: 'search' });
    if (isTV()) filter.classList.add('hidden'); // digitar com o controle é ruim; a lista já vem na ordem
    const body = h('div', { class: 'p-list-body' });
    const draw = () => {
      clear(body);
      const q = filter.value.trim().toLowerCase();
      this.queue.forEach((c, i) => {
        if (q && !c.title.toLowerCase().includes(q)) return;
        body.appendChild(h('button', { class: `p-list-item${i === this.index ? ' active' : ''}`, onclick: () => { this.play(i); if (isTV()) this.toggleList(false); } },
          h('span', { class: 'num' }, c.channelNumber || i + 1), art(c.image, c.title, 'mini-logo'), h('span', { class: 'name' }, c.title)));
      });
    };
    filter.addEventListener('input', draw);
    clear(this.channelList).append(
      h('div', { class: 'p-menu-head' }, h('span', null, 'Canais'),
        h('button', { class: 'icon-btn', title: 'Fechar', onclick: () => this.toggleList(false) }, icon('close', 24))),
      h('div', { class: 'p-list-filter' }, filter), body);
    draw();
    const active = body.querySelector('.active');
    if (active) active.scrollIntoView({ block: 'center' });
  }

  // ---------------- Interação ----------------

  poke() {
    this.root.classList.add('ui');
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      if (this.video.paused || this.menuOpen || this.listOpen || !this.errorEl.classList.contains('hidden')) return;
      this.root.classList.remove('ui');
    }, 3200);
  }

  onKey(e) {
    if (!current || current !== this) return;
    if (document.querySelector('.dialog-backdrop')) return;
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' && t.type !== 'range');
    if (typing && e.key !== 'Escape') return;
    const tv = isTV();
    // Com menu, lista, erro ou "próximo episódio" na tela, as setas e o OK andam por eles.
    const overlay = this.menuOpen || this.listOpen || !this.errorEl.classList.contains('hidden') || !this.nextOverlay.classList.contains('hidden');
    let handled = true;
    switch (e.key) {
      case ' ': case 'k': case 'K': case 'MediaPlayPause': this.togglePlay(); break;
      case 'MediaPlay': if (this.video.paused) this.togglePlay(); break;
      case 'MediaPause': if (!this.video.paused) this.togglePlay(); break;
      case 'MediaStop': this.close(); break;
      case 'MediaRewind': this.skip(-30); break;
      case 'MediaFastForward': this.skip(30); break;
      case 'Escape': case 'Backspace':
        if (this.menuOpen) this.toggleMenu(false);
        else if (this.listOpen) this.toggleList(false);
        else if (document.body.classList.contains('fullscreen') && e.key === 'Escape') window.native.setFullscreen(false);
        else this.close();
        break;
      case 'f': case 'F': window.native.setFullscreen(); break;
      case 'm': case 'M': this.toggleMute(); break;
      case 'o': case 'O': this.toggleMenu(); break;
      case 'l': case 'L': this.toggleList(); break;
      case 'ArrowLeft':
        if (overlay) handled = false;
        else if (this.isLive) { if (tv) this.toggleMenu(true); else handled = false; }
        else this.skip(e.shiftKey ? -30 : -10);
        break;
      case 'ArrowRight':
        if (overlay) handled = false;
        else if (this.isLive) { if (tv && this.queue.length > 1) this.toggleList(true); else handled = false; }
        else this.skip(e.shiftKey ? 30 : 10);
        break;
      case 'ArrowUp':
        if (overlay) handled = false;
        else if (this.isLive) this.step(1);
        else if (!tv) this.changeVolume(0.05);
        break;
      case 'ArrowDown':
        if (overlay) handled = false;
        else if (this.isLive) this.step(-1);
        else if (tv) this.toggleMenu(true);
        else this.changeVolume(-0.05);
        break;
      case 'PageUp': if (this.isLive) this.step(1); else handled = false; break;
      case 'PageDown': if (this.isLive) this.step(-1); else handled = false; break;
      case 'n': case 'N': if (this.item.kind === 'EPISODE') this.step(1); else handled = false; break;
      case 'Enter':
        if (this.numberBuffer) this.commitNumber();
        else if (overlay || !tv) handled = false;
        else if (this.isLive) this.showBanner();
        else this.togglePlay();
        break;
      default:
        if (/^[0-9]$/.test(e.key) && this.isLive) this.typeNumber(e.key);
        else handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); this.poke(); }
    else if (tv) this.poke();
  }

  typeNumber(d) {
    this.numberBuffer = (this.numberBuffer + d).slice(-5);
    this.numberEl.textContent = this.numberBuffer;
    this.numberEl.classList.remove('hidden');
    clearTimeout(this.numberTimer);
    this.numberTimer = setTimeout(() => this.commitNumber(), 1500);
  }

  commitNumber() {
    clearTimeout(this.numberTimer);
    const n = Number(this.numberBuffer);
    this.numberBuffer = '';
    this.numberEl.classList.add('hidden');
    const idx = this.queue.findIndex((c) => c.channelNumber === n);
    if (idx >= 0) this.play(idx);
    else toast(`Canal ${n} não encontrado nesta lista`);
  }

  close(silent = false) {
    this.saveProgress();
    clearInterval(this.nextTimer);
    clearTimeout(this.hideTimer);
    clearTimeout(this.bannerTimer);
    window.removeEventListener('keydown', this.keyHandler, true);
    this.resizeObs.disconnect();
    this.engine.destroy();
    this.root.remove();
    document.body.classList.remove('playing');
    if (current === this) current = null;
    if (document.body.classList.contains('fullscreen') && !silent) window.native.setFullscreen(false);
    if (!silent && this.onClose) this.onClose();
    if (isTV() && !silent) {
      const p = this.prevFocus;
      if (p && p.isConnected && p !== document.body && !p.closest('.hidden, .covered')) p.focus({ preventScroll: true });
      else {
        // A tela foi redesenhada (ex.: detalhes com o progresso novo): foca o primeiro item quando ela voltar.
        let tries = 0;
        const again = () => {
          const a = document.activeElement;
          if (a && a !== document.body && a.isConnected) return;
          const page = [...document.querySelectorAll('.page-root:not(.covered)')].pop();
          if (page && page.querySelector('button')) focusFirst(page);
          else if (++tries < 20) setTimeout(again, 100);
        };
        setTimeout(again, 50);
      }
    }
  }
}

// ---------------- Atalhos para montar as filas ----------------

export function playChannels(channels, index, opts) {
  const fmt = store.liveFormat();
  return openPlayer(channels.map((c) => ({
    kind: 'LIVE', id: String(c.id), title: c.name, url: api.liveUrl(c.id, fmt), image: c.logo, channelNumber: c.num || null,
  })), index, opts);
}

export function playMovie(movie, startSec = 0, opts) {
  return openPlayer([{
    kind: 'MOVIE', id: String(movie.id), title: movie.name, url: api.movieUrl(movie), image: movie.poster, startSec,
  }], 0, opts);
}

export function playEpisodes(info, episodes, index, startSec = 0, opts) {
  return openPlayer(episodes.map((e, i) => ({
    kind: 'EPISODE', id: String(e.id), title: info.series.name, subtitle: `T${e.season} E${e.number} · ${e.title}`,
    url: api.episodeUrl(e), image: e.image || info.series.cover, seriesId: String(info.series.id),
    startSec: i === index ? startSec : 0,
  })), index, opts);
}
