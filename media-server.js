// Servidor de vídeo local do Click TV para computador (roda no processo principal).
//
// Por que existe: o navegador interno (Chromium) pede vídeo de um jeito diferente do app Android
// (cabeçalhos extras, pedidos parciais, CORS) e muitos painéis IPTV recusam. Aqui todo vídeo passa
// por http://127.0.0.1:<porta>/ e é buscado com o mesmo pedido simples do app Android.
//
//   /m?u=<link>           repassa o vídeo (Range, redirecionamentos, CORS); ao vivo reconecta sozinho
//                         quando o servidor derruba; listas .m3u8 têm os links reescritos para cá.
//   /probe?u=<link>       descobre duração, codecs e faixas de áudio (FFmpeg).
//   /x?u=<link>&ss=&a=    converte na hora para MPEG-TS com H.264/HEVC + AAC (FFmpeg), para formatos
//                         que o Chromium não toca (AC3/E-AC3/DTS, MKV, AVI, MPEG-2...).
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const LIVE_RECONNECT_TRIES = 6;

function create({ userAgent, ffmpegPath, log = () => {} }) {
  let base = '';
  const children = new Set();

  // ---------------- Pedido ao servidor IPTV (igual ao Android/okhttp) ----------------
  function upstream(url, { range, method = 'GET' } = {}, redirects = 6) {
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(url); } catch (e) { reject(e); return; }
      const lib = u.protocol === 'https:' ? https : http;
      const headers = { 'User-Agent': userAgent, 'Accept-Encoding': 'identity', Connection: 'Keep-Alive' };
      if (range) headers.Range = range;
      const req = lib.request(u, { method, headers, timeout: 20000 }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
          res.resume();
          resolve(upstream(new URL(res.headers.location, u).toString(), { range, method }, redirects - 1));
          return;
        }
        res.finalUrl = u.toString();
        resolve(res);
      });
      req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
      req.on('error', reject);
      req.end();
    });
  }

  const isPlaylist = (res, url) => /mpegurl/i.test(res.headers['content-type'] || '') || /\.m3u8?(\?|$)/i.test(url.split('#')[0]);
  const proxied = (abs) => `${base}/m?u=${encodeURIComponent(abs)}`;

  function rewritePlaylist(text, finalUrl) {
    return text.split(/\r?\n/).map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_m, uri) => `URI="${proxied(new URL(uri, finalUrl).toString())}"`);
      }
      return proxied(new URL(t, finalUrl).toString());
    }).join('\n');
  }

  const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': '*', 'Access-Control-Allow-Headers': '*' };

  // ---------------- /m : repasse ----------------
  async function handlePass(req, res, url, q) {
    const live = q.get('live') === '1';
    const range = req.headers.range;
    let up;
    try {
      up = await upstream(url, { range, method: req.method === 'HEAD' ? 'HEAD' : 'GET' });
    } catch (e) {
      log('media', 'falha ao conectar', e.code || e.message);
      res.writeHead(502, CORS);
      res.end();
      return;
    }
    if (up.statusCode >= 400) {
      log('media', 'servidor respondeu', up.statusCode);
      up.resume();
      res.writeHead(up.statusCode, CORS);
      res.end();
      return;
    }
    if (isPlaylist(up, up.finalUrl)) {
      const chunks = [];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => {
        const body = rewritePlaylist(Buffer.concat(chunks).toString('utf8'), up.finalUrl);
        res.writeHead(200, { ...CORS, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
        res.end(body);
      });
      up.on('error', () => { try { res.destroy(); } catch {} });
      return;
    }
    const headers = { ...CORS };
    for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      if (up.headers[k]) headers[k] = up.headers[k];
    }
    if (live) { delete headers['content-length']; headers['Cache-Control'] = 'no-cache'; }
    res.writeHead(up.statusCode, headers);
    if (req.method === 'HEAD') { up.resume(); res.end(); return; }

    let closed = false;
    let current = up;
    res.on('close', () => { closed = true; try { current.destroy(); } catch {} });
    if (!live) {
      up.pipe(res);
      up.on('error', () => { try { res.destroy(); } catch {} });
      return;
    }
    // Ao vivo: quando o servidor fecha a conexão (acontece de tempos em tempos), reconecta
    // e continua mandando o vídeo para o player, sem ele perceber.
    let fails = 0;
    const pump = (stream) => {
      current = stream;
      stream.on('data', (c) => { fails = 0; if (!res.write(c)) { stream.pause(); res.once('drain', () => stream.resume()); } });
      const next = async () => {
        if (closed) return;
        stream.removeAllListeners('end');
        stream.removeAllListeners('error');
        while (!closed && fails < LIVE_RECONNECT_TRIES) {
          fails++;
          await new Promise((r) => setTimeout(r, Math.min(4000, 400 * fails)));
          if (closed) return;
          try {
            const again = await upstream(url);
            if (again.statusCode < 400) { log('media', 'ao vivo reconectado'); pump(again); return; }
            again.resume();
          } catch (e) { /* tenta de novo */ }
        }
        try { res.end(); } catch {}
      };
      stream.on('end', next);
      stream.on('error', next);
    };
    pump(up);
  }

  // ---------------- FFmpeg ----------------
  function ffmpegAvailable() {
    return !!ffmpegPath && (ffmpegPath === 'ffmpeg' || fs.existsSync(ffmpegPath));
  }

  function run(args) {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(child);
    child.on('exit', () => children.delete(child));
    child.on('error', () => children.delete(child));
    return child;
  }

  function parseProbe(text) {
    const out = { duration: 0, video: null, audio: [], subtitles: [] };
    const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
    if (d) out.duration = Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]);
    const fmt = /Input #0, ([^,]+(?:,[^,]+)*?), from/.exec(text);
    out.format = fmt ? fmt[1] : '';
    const re = /Stream #0:(\d+)(?:\[[^\]]*\])?(?:\(([a-z]{2,3})\))?[^:]*: (Video|Audio|Subtitle): ([a-z0-9_]+)([^\n]*)/gi;
    let m;
    let ai = 0;
    let si = 0;
    while ((m = re.exec(text))) {
      const [, , lang, type, codec, rest] = m;
      if (type === 'Video' && !out.video && !/attached pic/.test(rest)) out.video = { codec };
      else if (type === 'Audio') out.audio.push({ index: ai++, codec, language: lang || null, channels: /5\.1|7\.1/.test(rest) ? 6 : 2 });
      else if (type === 'Subtitle') out.subtitles.push({ index: si++, codec, language: lang || null });
    }
    return out;
  }

  function handleProbe(res, url) {
    if (!ffmpegAvailable()) { res.writeHead(501, CORS); res.end('{}'); return; }
    const child = run(['-hide_banner', '-nostdin', '-analyzeduration', '5000000', '-probesize', '5000000', '-i', proxied(url)]);
    let err = '';
    child.stderr.on('data', (c) => { err += c; if (err.length > 200000) err = err.slice(-200000); });
    const timer = setTimeout(() => child.kill('SIGKILL'), 20000);
    child.on('close', () => {
      clearTimeout(timer);
      res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
      res.end(JSON.stringify(parseProbe(err)));
    });
    res.on('close', () => { if (child.exitCode === null) child.kill('SIGKILL'); });
  }

  function handleTranscode(req, res, url, q) {
    if (!ffmpegAvailable()) { res.writeHead(501, CORS); res.end(); return; }
    const ss = Math.max(0, Number(q.get('ss')) || 0);
    const a = Math.max(0, Number(q.get('a')) || 0);
    const live = q.get('live') === '1';
    const vcodec = q.get('vc') || '';
    // Vídeo: H.264/HEVC passam direto (sem perder qualidade); outros (MPEG-2, etc.) são convertidos.
    const copyVideo = !vcodec || /^(h264|hevc)$/.test(vcodec);
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-fflags', '+genpts+discardcorrupt'];
    if (ss > 0) args.push('-ss', String(ss));
    args.push('-i', proxied(url) + (live ? '&live=1' : ''));
    args.push('-map', '0:v:0?', '-map', `0:a:${a}?`);
    if (copyVideo) args.push('-c:v', 'copy');
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p');
    args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000');
    args.push('-sn', '-dn', '-f', 'mpegts', '-mpegts_copyts', '0', '-muxdelay', '0', '-max_interleave_delta', '0', 'pipe:1');
    const child = run(args);
    let err = '';
    child.stderr.on('data', (c) => { err = (err + c).slice(-4000); });
    child.on('close', (code) => { if (code) log('ffmpeg', code, err.trim().split('\n').slice(-3).join(' | ')); });
    res.writeHead(200, { ...CORS, 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-cache' });
    child.stdout.pipe(res);
    res.on('close', () => { if (child.exitCode === null) child.kill('SIGKILL'); });
  }

  // ---------------- Servidor ----------------
  const server = http.createServer((req, res) => {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch { res.writeHead(400); res.end(); return; }
    if (req.method === 'OPTIONS') { res.writeHead(204, { ...CORS, 'Access-Control-Allow-Methods': 'GET, HEAD' }); res.end(); return; }
    const target = u.searchParams.get('u');
    if (!target || !/^https?:\/\//i.test(target)) { res.writeHead(400, CORS); res.end(); return; }
    if (u.pathname === '/m') handlePass(req, res, target, u.searchParams);
    else if (u.pathname === '/probe') handleProbe(res, target);
    else if (u.pathname === '/x') handleTranscode(req, res, target, u.searchParams);
    else { res.writeHead(404, CORS); res.end(); }
  });
  server.keepAliveTimeout = 60000;

  return {
    start: () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve(base);
    })),
    get base() { return base; },
    hasFfmpeg: ffmpegAvailable,
    stop() {
      for (const c of children) { try { c.kill('SIGKILL'); } catch {} }
      try { server.closeAllConnections(); server.close(); } catch {}
    },
    _parseProbe: parseProbe,
  };
}

/** Onde está o FFmpeg: dentro do app (Mac/Windows), variável de ambiente (testes) ou no sistema. */
function findFfmpeg(app) {
  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [];
  if (process.env.CLICKTV_FFMPEG) candidates.push(process.env.CLICKTV_FFMPEG);
  if (app && app.isPackaged) candidates.push(path.join(process.resourcesPath, 'ffmpeg', name));
  candidates.push(path.join(__dirname, 'vendor', 'ffmpeg', `${process.platform}-${process.arch}`, name));
  for (const c of candidates) {
    if (c && fs.existsSync(c)) {
      if (process.platform === 'darwin') {
        // Zip baixado da internet: tira a "quarentena" do FFmpeg para o macOS deixar o app usá-lo.
        try { require('child_process').execFileSync('/usr/bin/xattr', ['-d', 'com.apple.quarantine', c], { stdio: 'ignore' }); } catch (e) { /* já liberado */ }
        try { fs.chmodSync(c, 0o755); } catch (e) { /* somente leitura */ }
      }
      return c;
    }
  }
  for (const dir of ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin']) {
    const c = path.join(dir, name);
    if (fs.existsSync(c)) return c;
  }
  return null;
}

module.exports = { create, findFfmpeg };
