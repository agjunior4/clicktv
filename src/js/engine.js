// Motor de reprodução: escolhe a melhor forma de tocar cada tipo de link.
//  - Ao vivo .ts  -> mpegts.js (MPEG-TS via Media Source), com reserva em HLS (.m3u8)
//  - .m3u8        -> hls.js
//  - Filmes/séries (mp4, mkv, ...) -> player nativo do Chromium

const Hls = window.Hls;
const mpegts = window.mpegts;

export class Engine {
  /**
   * @param {HTMLVideoElement} video
   * @param {{onError?: (msg: string) => void, onTracks?: () => void}} callbacks
   */
  constructor(video, callbacks = {}) {
    this.video = video;
    this.cb = callbacks;
    this.hls = null;
    this.ts = null;
    this.url = null;
    this.live = false;
    this.triedFallback = false;
    this.loadId = 0;
    this._onVideoError = () => this._nativeError();
    this._onTracks = () => this.cb.onTracks && this.cb.onTracks();
    video.addEventListener('error', this._onVideoError);
    video.addEventListener('loadedmetadata', this._onTracks);
    if (video.audioTracks) {
      video.audioTracks.addEventListener('addtrack', this._onTracks);
      video.audioTracks.addEventListener('removetrack', this._onTracks);
    }
    if (video.textTracks) video.textTracks.addEventListener('addtrack', this._onTracks);
  }

  /** Carrega e toca. startSec: posição inicial (filmes). */
  load(url, { live = false, startSec = 0 } = {}) {
    this._teardown();
    this.url = url;
    this.live = live;
    this.triedFallback = false;
    this.loadId++;
    this.startSec = startSec;
    this.chain = null;
    const ext = (url.split('?')[0].split('.').pop() || '').toLowerCase();
    // TV LG: o player da própria TV decodifica mais formatos (AC3, HEVC, MKV) e usa o hardware.
    // Tenta ele primeiro; se falhar, ao vivo cai para o outro formato e por fim para hls.js/mpegts.js.
    if (window.native && window.native.nativeMedia) {
      this.chain = [url];
      if (live && ext === 'ts') this.chain.push(url.replace(/\.ts(\?|$)/i, '.m3u8$1'));
      if (live && ext === 'm3u8') this.chain.push(url.replace(/\.m3u8(\?|$)/i, '.ts$1'));
      this._nextNative();
      return;
    }
    this._startMse(url, startSec, ext);
  }

  _startMse(url, startSec, ext) {
    const live = this.live;
    if (ext === 'm3u8') this._playHls(url, startSec);
    else if (live && ext === 'ts') this._playTs(url);
    else this._playNative(url, startSec, ext);
  }

  _nextNative() {
    const u = this.chain.shift();
    if (!u) {
      this.chain = null;
      if (!this.live) { this._fail(this.lastNativeMsg || 'Não foi possível reproduzir este vídeo.'); return; }
      const ext = (this.url.split('?')[0].split('.').pop() || '').toLowerCase();
      this._teardown();
      this._startMse(this.url, 0, ext);
      return;
    }
    const v = this.video;
    if (v.getAttribute('src')) { v.removeAttribute('src'); try { v.load(); } catch (e) { /* ok */ } }
    v.src = u;
    // Se o player da TV não começar em 15 s, tenta a próxima opção.
    clearTimeout(this.nativeTimer);
    const loadId = this.loadId;
    this.nativeTimer = setTimeout(() => {
      if (loadId === this.loadId && this.chain && v.readyState < 3 && !this.hls && !this.ts) {
        this.lastNativeMsg = 'O conteúdo demorou demais para abrir.';
        this._nextNative();
      }
    }, 15000);
    v.addEventListener('playing', () => clearTimeout(this.nativeTimer), { once: true });
    const startSec = this.startSec;
    if (startSec > 0) {
      const id = this.loadId;
      v.addEventListener('loadedmetadata', () => {
        if (id === this.loadId && startSec < (v.duration || Infinity) - 5) v.currentTime = startSec;
      }, { once: true });
    }
    this._play();
  }

  _playNative(url, startSec, ext) {
    const v = this.video;
    if (ext === 'ts' && mpegts && mpegts.isSupported()) {
      this._playTs(url, false);
      return;
    }
    v.src = url;
    if (startSec > 0) {
      const id = this.loadId;
      v.addEventListener('loadedmetadata', () => {
        if (id === this.loadId && startSec < (v.duration || Infinity) - 5) v.currentTime = startSec;
      }, { once: true });
    }
    this._play();
  }

  _playTs(url, live = true) {
    if (!mpegts || !mpegts.isSupported()) {
      this._fallbackHls();
      return;
    }
    const player = mpegts.createPlayer(
      { type: 'mpegts', isLive: live, url },
      {
        enableWorker: false,
        lazyLoad: !live,
        liveBufferLatencyChasing: live,
        liveBufferLatencyMaxLatency: 8,
        liveBufferLatencyMinRemain: 2,
        autoCleanupSourceBuffer: true,
        autoCleanupMaxBackwardDuration: 60,
        autoCleanupMinBackwardDuration: 30,
        fixAudioTimestampGap: true,
      },
    );
    this.ts = player;
    player.on(mpegts.Events.ERROR, (type, detail) => {
      if (this.ts !== player) return;
      if (live && !this.triedFallback) this._fallbackHls();
      else this._fail(type === mpegts.ErrorTypes.NETWORK_ERROR
        ? 'Não foi possível abrir este canal. Ele pode estar fora do ar.'
        : `Erro ao reproduzir (${detail || type}).`);
    });
    player.on(mpegts.Events.MEDIA_INFO, this._onTracks);
    player.attachMediaElement(this.video);
    player.load();
    this._play();
  }

  /** Muitos servidores entregam o mesmo canal em HLS quando o .ts falha. */
  _fallbackHls() {
    this.triedFallback = true;
    const hlsUrl = this.url.replace(/\.ts(\?|$)/i, '.m3u8$1');
    if (hlsUrl === this.url) { this._fail('Não foi possível abrir este canal.'); return; }
    this._teardown();
    this._playHls(hlsUrl, 0, true);
  }

  _playHls(url, startSec, isFallback = false) {
    if (!Hls || !Hls.isSupported()) {
      this.video.src = url;
      this._play();
      return;
    }
    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      startPosition: startSec > 0 ? startSec : -1,
      backBufferLength: 60,
      manifestLoadingMaxRetry: 2,
      levelLoadingMaxRetry: 3,
      fragLoadingMaxRetry: 4,
      renderTextTracksNatively: true,
      subtitleDisplay: false,
    });
    this.hls = hls;
    hls.on(Hls.Events.MANIFEST_PARSED, () => { this._play(); this._onTracks(); });
    hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, this._onTracks);
    hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, this._onTracks);
    hls.on(Hls.Events.LEVELS_UPDATED, this._onTracks);
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (this.hls !== hls || !data.fatal) return;
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return; }
      if (!isFallback && this.live && !this.triedFallback && /\.m3u8/i.test(this.url)) {
        // Canal pedido em HLS e falhou: tenta o .ts.
        this.triedFallback = true;
        const tsUrl = this.url.replace(/\.m3u8(\?|$)/i, '.ts$1');
        this._teardown();
        this._playTs(tsUrl);
        return;
      }
      this._fail(data.type === Hls.ErrorTypes.NETWORK_ERROR
        ? 'Não foi possível abrir este conteúdo. Ele pode estar fora do ar.'
        : 'Erro ao reproduzir este conteúdo.');
    });
    hls.loadSource(url);
    hls.attachMedia(this.video);
  }

  _nativeError() {
    if (this.hls || this.ts || !this.video.getAttribute('src')) return;
    const err = this.video.error;
    if (!err) return;
    let msg;
    if (err.code === 4) {
      const ext = (this.url.split('?')[0].split('.').pop() || '').toUpperCase();
      msg = `Este formato de vídeo (${ext}) não é suportado ${(window.native && window.native.deviceLabel) || 'no computador'}, ou o arquivo não está disponível.`;
    } else if (err.code === 2) {
      msg = 'Falha de conexão ao carregar o vídeo.';
    } else {
      msg = 'Não foi possível reproduzir este vídeo (codec não suportado).';
    }
    if (this.chain) { this.lastNativeMsg = msg; this._nextNative(); return; }
    this._fail(msg);
  }

  _fail(msg) {
    this.cb.onError && this.cb.onError(msg);
  }

  _play() {
    const p = this.video.play();
    if (p && p.catch) p.catch(() => {});
  }

  _teardown() {
    clearTimeout(this.nativeTimer);
    if (this.hls) { try { this.hls.destroy(); } catch {} this.hls = null; }
    if (this.ts) {
      const t = this.ts;
      this.ts = null;
      try { t.pause(); t.unload(); t.detachMediaElement(); t.destroy(); } catch {}
    }
    const v = this.video;
    if (v.getAttribute('src')) {
      v.removeAttribute('src');
      try { v.load(); } catch {}
    }
  }

  stop() {
    this.loadId++;
    this._teardown();
  }

  destroy() {
    this.stop();
    this.video.removeEventListener('error', this._onVideoError);
    this.video.removeEventListener('loadedmetadata', this._onTracks);
  }

  /** Volta ao "ao vivo" (depois de pausar um canal). */
  seekToLiveEdge() {
    const v = this.video;
    if (this.hls && this.hls.liveSyncPosition) v.currentTime = this.hls.liveSyncPosition;
    else if (v.buffered.length) v.currentTime = Math.max(0, v.buffered.end(v.buffered.length - 1) - 1);
  }

  // ---------------- Faixas ----------------

  /** [{id, label, language, active}] */
  audioTracks() {
    if (this.hls && this.hls.audioTracks && this.hls.audioTracks.length > 1) {
      return this.hls.audioTracks.map((t, i) => ({
        id: i, label: trackName(t.name, t.lang, i), language: t.lang || null, active: i === this.hls.audioTrack,
      }));
    }
    const list = this.video.audioTracks;
    if (!list || list.length < 2) return [];
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      out.push({ id: i, label: trackName(t.label, t.language, i), language: t.language || null, active: t.enabled });
    }
    return out;
  }

  setAudioTrack(id) {
    if (this.hls && this.hls.audioTracks && this.hls.audioTracks.length > 1) { this.hls.audioTrack = id; return; }
    const list = this.video.audioTracks;
    if (!list) return;
    const t = this.video.currentTime;
    for (let i = 0; i < list.length; i++) list[i].enabled = i === id;
    // O Chromium às vezes precisa de um "seek" para trocar o áudio na hora.
    if (!this.live && isFinite(t)) this.video.currentTime = t;
  }

  /** Legendas: [{id, label, language, active}] */
  textTracks() {
    const list = this.video.textTracks;
    const out = [];
    for (let i = 0; i < (list ? list.length : 0); i++) {
      const t = list[i];
      if (t.kind !== 'subtitles' && t.kind !== 'captions') continue;
      out.push({ id: i, label: trackName(t.label, t.language, out.length), language: t.language || null, active: t.mode === 'showing' });
    }
    return out;
  }

  /** id = -1 desliga. */
  setTextTrack(id) {
    const list = this.video.textTracks;
    for (let i = 0; i < (list ? list.length : 0); i++) {
      const t = list[i];
      if (t.kind !== 'subtitles' && t.kind !== 'captions') continue;
      t.mode = i === id ? 'showing' : 'disabled';
    }
    if (this.hls) {
      const hlsIdx = id >= 0 ? this.hls.subtitleTracks.findIndex((s) => list[id] && s.name === list[id].label) : -1;
      this.hls.subtitleTrack = hlsIdx;
      this.hls.subtitleDisplay = id >= 0;
    }
  }

  /** Qualidades (só HLS com várias). [{id, label, active}] ; id -1 = automática. */
  levels() {
    if (!this.hls || !this.hls.levels || this.hls.levels.length < 2) return [];
    const auto = this.hls.autoLevelEnabled;
    return [
      { id: -1, label: 'Automática', active: auto },
      ...this.hls.levels.map((l, i) => ({
        id: i,
        label: l.height ? `${l.height}p` : `${Math.round((l.bitrate || 0) / 1000)} kbps`,
        active: !auto && this.hls.currentLevel === i,
      })),
    ];
  }

  setLevel(id) {
    if (this.hls) this.hls.currentLevel = id;
  }
}

const LANGS = {
  por: 'Português', pt: 'Português', 'pt-br': 'Português (Brasil)', pob: 'Português (Brasil)', eng: 'Inglês', en: 'Inglês',
  spa: 'Espanhol', es: 'Espanhol', fre: 'Francês', fra: 'Francês', fr: 'Francês', ger: 'Alemão', deu: 'Alemão', de: 'Alemão',
  ita: 'Italiano', it: 'Italiano', jpn: 'Japonês', ja: 'Japonês', kor: 'Coreano', ko: 'Coreano', und: '',
};

export function trackName(label, language, index) {
  const lang = LANGS[(language || '').toLowerCase()] ?? (language || '');
  let l = (label || '').trim();
  if (/^(sound|video|subtitle|text)handler$/i.test(l) || /^track\s*\d+$/i.test(l)) l = '';
  if (l && lang && !l.toLowerCase().includes(lang.toLowerCase())) return `${l} (${lang})`;
  return l || lang || `Faixa ${index + 1}`;
}
