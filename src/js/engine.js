// Motor de reprodução: escolhe a melhor forma de tocar cada tipo de link.
//  - Ao vivo .ts  -> mpegts.js (MPEG-TS via Media Source), com reserva em HLS (.m3u8)
//  - .m3u8        -> hls.js
//  - Filmes/séries (mp4, mkv, ...) -> player nativo do Chromium

const Hls = window.Hls;
const mpegts = window.mpegts;
// Os avisos internos do mpegts.js (ex.: conexão encerrada pelo servidor) são tratados pelo app.
if (mpegts && mpegts.LoggingControl) { try { mpegts.LoggingControl.enableAll = false; } catch (e) { /* ok */ } }

// Computador: o vídeo passa pelo servidor local do app (mesmo pedido do Android) e, se preciso,
// é convertido na hora pelo FFmpeg. Definido em app.js a partir de native.info().
const media = { base: null, ffmpeg: false };
export function configureMedia(info) {
  media.base = (info && info.mediaBase) || null;
  media.ffmpeg = !!(info && info.ffmpeg);
}
const viaProxy = (u, extra = '') => (media.base ? `${media.base}/m?u=${encodeURIComponent(u)}${extra}` : u);
const extOf = (u) => (u.split('?')[0].split('.').pop() || '').toLowerCase();
const OK_AUDIO = /^(aac|mp3|opus|vorbis|flac|mp4a|mp3a)/i;
const OK_VIDEO = /^(h264|hevc|vp8|vp9|av1|avc|hvc|hev)/i;
const OK_CONTAINER = ['mp4', 'm4v', 'mov', 'webm'];
function diag(line) { try { if (window.native && window.native.log) window.native.log(line); } catch (e) { /* ok */ } }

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
    this.tc = null; // conversão FFmpeg em andamento: {offset, duration, audio, audioList, vcodec}
    this.probe = null;
    this._onVideoError = () => this._nativeError();
    this._onEnded = () => { if (this.live) this._reconnect('fim do fluxo'); };
    video.addEventListener('ended', this._onEnded);
    this.watch = setInterval(() => this._watchdog(), 2000);
    this.reconnects = [];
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
    this.tc = null;
    this.probe = null;
    this.failed = false;
    this.audioChecked = false;
    this.lastProgress = { t: -1, at: Date.now() };
    if (!this.keepReconnects) this.reconnects = [];
    this.keepReconnects = false;
    const ext = extOf(url);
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
    // Computador com FFmpeg: filmes/séries são analisados antes; o que o Chromium não toca é convertido.
    if (!live && media.base && media.ffmpeg && ext !== 'm3u8') { this._probeThenPlay(url, startSec, ext); return; }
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

  async _probeThenPlay(url, startSec, ext) {
    const id = this.loadId;
    let info = null;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch(`${media.base}/probe?u=${encodeURIComponent(url)}`, { signal: ctrl.signal });
      clearTimeout(t);
      info = await r.json();
    } catch (e) { info = null; }
    if (id !== this.loadId) return;
    this.probe = info && (info.video || info.audio.length) ? info : null;
    if (this.probe) {
      const a = this.probe.audio;
      const audioOk = !a.length || OK_AUDIO.test(a[0].codec);
      const videoOk = !this.probe.video || OK_VIDEO.test(this.probe.video.codec);
      diag(`filme ${ext} vídeo=${this.probe.video ? this.probe.video.codec : '-'} áudio=${a.map((x) => x.codec).join(',') || '-'} dur=${Math.round(this.probe.duration)}`);
      if (!(audioOk && videoOk && OK_CONTAINER.includes(ext))) { this._transcode(startSec, 0); return; }
    } else diag(`filme ${ext}: análise falhou, tentando direto`);
    this._playNative(url, startSec, ext);
  }

  /** Converte na hora pelo FFmpeg (filmes: a partir de startSec; ao vivo: fluxo contínuo). */
  _transcode(startSec = 0, audioIdx = 0) {
    if (!media.base || !media.ffmpeg) { this._fail('Este formato de vídeo não é suportado no computador.'); return; }
    this._teardown();
    const p = this.probe;
    this.tc = {
      offset: this.live ? 0 : Math.max(0, startSec),
      duration: p ? p.duration : 0,
      audio: audioIdx,
      audioList: p ? p.audio : [],
      vcodec: p && p.video ? p.video.codec : '',
    };
    diag(`convertendo (${this.live ? 'ao vivo' : `a partir de ${Math.round(this.tc.offset)}s`}, áudio ${audioIdx})`);
    const q = `u=${encodeURIComponent(this.url)}&ss=${this.tc.offset}&a=${audioIdx}${this.live ? '&live=1' : ''}${this.tc.vcodec ? `&vc=${this.tc.vcodec}` : ''}`;
    this._playTs(`${media.base}/x?${q}`, true, { direct: true, latencyChasing: this.live, transcoded: true });
  }

  _playNative(url, startSec, ext) {
    const v = this.video;
    if (ext === 'ts' && mpegts && mpegts.isSupported()) {
      this._playTs(url, false);
      return;
    }
    v.src = viaProxy(url);
    if (startSec > 0) {
      const id = this.loadId;
      v.addEventListener('loadedmetadata', () => {
        if (id === this.loadId && startSec < (v.duration || Infinity) - 5) v.currentTime = startSec;
      }, { once: true });
    }
    this._play();
  }

  _playTs(url, live = true, opts = {}) {
    if (!mpegts || !mpegts.isSupported()) {
      this._fallbackHls();
      return;
    }
    const src = opts.direct ? url : viaProxy(url, live ? '&live=1' : '');
    const chase = opts.latencyChasing !== undefined ? opts.latencyChasing : live;
    const player = mpegts.createPlayer(
      { type: 'mpegts', isLive: live, url: src },
      {
        enableWorker: false,
        lazyLoad: !live,
        liveBufferLatencyChasing: chase,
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
      diag(`mpegts erro ${type} ${detail || ''}${opts.transcoded ? ' (convertido)' : ''}`);
      // Formato que o Chromium não decodifica (ex.: áudio AC3): converte pelo FFmpeg.
      if (!opts.transcoded && type === mpegts.ErrorTypes.MEDIA_ERROR && media.ffmpeg && media.base) {
        setTimeout(() => { if (this.ts === player) this._transcode(live ? 0 : this.video.currentTime, 0); }, 0);
        return;
      }
      if (opts.transcoded) {
        if (this.live) this._reconnect('conversão caiu');
        else this._fail('Não foi possível reproduzir este vídeo.');
        return;
      }
      if (live && !this.triedFallback) this._fallbackHls();
      else if (live && media.ffmpeg && media.base) this._transcode(0, 0);
      else this._fail(type === mpegts.ErrorTypes.NETWORK_ERROR
        ? 'Não foi possível abrir este canal. Ele pode estar fora do ar.'
        : `Erro ao reproduzir (${detail || type}).`);
    });
    player.on(mpegts.Events.MEDIA_INFO, (info) => {
      if (this.ts !== player) return;
      // Ao vivo com áudio/vídeo que o Chromium não toca (AC3, MPEG-2...): converte pelo FFmpeg.
      if (!opts.transcoded && media.ffmpeg && media.base && info) {
        const badAudio = info.hasAudio && info.audioCodec && !OK_AUDIO.test(info.audioCodec);
        const badVideo = info.hasVideo && info.videoCodec && !OK_VIDEO.test(info.videoCodec);
        if (badAudio || badVideo) {
          diag(`ao vivo com codec ${info.videoCodec || '-'} / ${info.audioCodec || '-'}: convertendo`);
          setTimeout(() => { if (this.ts === player) this._transcode(0, 0); }, 0);
          return;
        }
      }
      this._onTracks();
    });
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
      diag(`hls erro ${data.type} ${data.details || ''}`);
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        this.hlsMediaErrors = (this.hlsMediaErrors || 0) + 1;
        if ((data.details === 'bufferAddCodecError' || this.hlsMediaErrors > 2) && media.ffmpeg && media.base) {
          setTimeout(() => { if (this.hls === hls) this._transcode(this.live ? 0 : this.currentTime, 0); }, 0);
          return;
        }
        hls.recoverMediaError();
        return;
      }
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
    this.hlsMediaErrors = 0;
    hls.loadSource(viaProxy(url));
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
    diag(`vídeo erro ${err.code} ${err.message || ''}`);
    if (media.ffmpeg && media.base && !this.tc && (err.code === 3 || err.code === 4)) { this._transcode(this.live ? 0 : this.video.currentTime || this.startSec || 0, 0); return; }
    this._fail(msg);
  }

  // ---------------- Vigia do ao vivo: imagem parada ou fluxo encerrado -> reconecta ----------------

  _watchdog() {
    const v = this.video;
    if (!this.url || this.failed) return;
    // Áudio que o Chromium não decodifica (AC3/E-AC3/DTS): a imagem anda mas nenhum som é decodificado.
    // No computador, converte pelo FFmpeg (uma vez por vídeo).
    if (!this.tc && !this.audioChecked && media.ffmpeg && media.base && !v.paused && v.currentTime > 3
      && typeof v.webkitAudioDecodedByteCount === 'number' && v.webkitAudioDecodedByteCount === 0
      && (this.live || (this.probe && this.probe.audio.length))) {
      this.audioChecked = true;
      diag(`${this.live ? 'canal' : 'filme'} sem áudio decodificado: convertendo`);
      this._transcode(this.live ? 0 : this.currentTime, 0);
      return;
    }
    if (!this.live) return;
    if (v.paused || this.userPaused) { this.lastProgress = { t: v.currentTime, at: Date.now() }; return; }
    if (v.currentTime !== this.lastProgress.t) { this.lastProgress = { t: v.currentTime, at: Date.now() }; return; }
    const stuckFor = Date.now() - this.lastProgress.at;
    const limit = v.readyState === 0 && v.currentTime === 0 ? 25000 : 8000; // abrindo o canal pode demorar mais
    if (stuckFor > limit) this._reconnect(`imagem parada há ${Math.round(stuckFor / 1000)}s`);
  }

  _reconnect(reason) {
    if (!this.live || !this.url || this.failed) return;
    const now = Date.now();
    this.reconnects = this.reconnects.filter((t) => now - t < 120000);
    if (this.reconnects.length >= 5) {
      diag(`ao vivo: desistindo (${reason})`);
      this._fail('O canal parou de responder. Ele pode estar instável ou fora do ar.');
      return;
    }
    this.reconnects.push(now);
    diag(`ao vivo: reconectando (${reason})`);
    if (this.cb.onReconnect) this.cb.onReconnect(reason);
    const wasTc = !!this.tc;
    // Depois de 2 tentativas no mesmo formato, alterna .ts <-> .m3u8.
    let url = this.url;
    if (this.reconnects.length >= 3 && !wasTc) {
      if (/\.ts(\?|$)/i.test(url)) url = url.replace(/\.ts(\?|$)/i, '.m3u8$1');
      else if (/\.m3u8(\?|$)/i.test(url)) url = url.replace(/\.m3u8(\?|$)/i, '.ts$1');
    }
    this.keepReconnects = true;
    if (wasTc) {
      this.lastProgress = { t: -1, at: Date.now() };
      this._transcode(0, this.tc.audio);
    } else this.load(url, { live: true });
  }

  _fail(msg) {
    this.failed = true;
    diag(`erro mostrado: ${msg}`);
    this.cb.onError && this.cb.onError(msg);
  }

  // ---------------- Tempo (filmes convertidos começam em "offset") ----------------

  get currentTime() { return (this.tc ? this.tc.offset : 0) + (this.video.currentTime || 0); }
  get duration() {
    if (this.tc) return this.tc.duration > 0 ? this.tc.duration : NaN;
    const d = this.video.duration;
    if (isFinite(d) && d > 0) return d;
    return this.probe && this.probe.duration > 0 ? this.probe.duration : d;
  }
  bufferedEnd() {
    const v = this.video;
    const c = v.currentTime;
    let end = 0;
    for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= c + 1) end = Math.max(end, v.buffered.end(i));
    return (this.tc ? this.tc.offset : 0) + end;
  }
  seekTo(t) {
    const d = this.duration;
    const target = Math.max(0, isFinite(d) ? Math.min(d - 1, t) : t);
    if (this.tc && !this.live) { this._transcode(target, this.tc.audio); return; }
    this.video.currentTime = target;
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
    this.url = null;
    this._teardown();
  }

  destroy() {
    this.stop();
    clearInterval(this.watch);
    this.video.removeEventListener('ended', this._onEnded);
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
    if (this.tc && this.tc.audioList.length > 1) {
      return this.tc.audioList.map((a, i) => ({
        id: i, label: trackName(`${a.codec.toUpperCase()}${a.channels > 2 ? ' 5.1' : ''}`, a.language, i), language: a.language, active: i === this.tc.audio,
      }));
    }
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
    if (this.tc) { if (id !== this.tc.audio) this._transcode(this.live ? 0 : this.currentTime, id); return; }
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
