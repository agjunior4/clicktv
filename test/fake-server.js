// Servidor Xtream Codes de demonstração (nomes e imagens fictícios), para testes e capturas.
const http = require('http');
const fs = require('fs');
const path = require('path');

const MEDIA = path.join(__dirname, 'media');
// Casos difíceis, como nos painéis reais:
const AC3_CHANNEL = 111; // canal ao vivo com áudio AC3 (o Chromium não decodifica)
const FLAKY_CHANNEL = 109; // canal que derruba a conexão a cada 6 s
const MKV_MOVIE = 205; // filme .mkv com duas faixas de áudio AC3
const reEsc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const movieNames = ['Horizonte Perdido', 'A Última Fronteira', 'Noite em Lisboa', 'Código Vermelho', 'O Jardim Secreto',
  'Velocidade Máxima 3', 'Mar Aberto', 'Cidade de Neon', 'O Silêncio', 'Rota 66', 'Amor em Paris', 'Planeta Gelo',
  'Missão Alfa', 'O Herdeiro', 'Sombras do Passado', 'Dia de Sorte', 'A Grande Virada', 'Tempestade', 'Eclipse', 'Raízes'];
const seriesNames = ['Detetives do Sul', 'Reino Distante', 'A Família Souza', 'Hospital Central', 'Fronteira Norte', 'Laboratório X'];
const channelNames = ['Click News', 'Esporte Total', 'Cine Max HD', 'Kids Mundo', 'Música Já', 'Documentários+',
  'Novela Brasil', 'Culinária TV', 'Viagem HD', 'Games Channel', 'Notícias 24h', 'Rede Local'];
const palette = ['#8E1B3A', '#6A1B6E', '#3B6B12', '#8A4B0E', '#0E5A7A', '#1B6B4E', '#2E3A8A', '#7A1E1E'];
const shows = [['Jornal da Noite', 50], ['Futebol ao Vivo', 110], ['Filme: Mar Aberto', 120], ['Desenhos da Manhã', 40],
  ['Música Já Especial', 60], ['Documentário: Oceanos', 55], ['Entrevista Click', 35], ['Série: Cidade de Neon', 45]];

function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

function svg(t, w, h, kind) {
  const c = palette[hash(t) % palette.length];
  const text = kind === 'b' ? '' : kind === 'c'
    ? `<text x="50%" y="56%" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="${Math.round(w / 9)}" fill="#fff">${esc(t)}</text>`
    : `<text x="${w / 14}" y="${h - h / 9}" font-family="Arial, sans-serif" font-weight="700" font-size="${Math.round(w / 11)}" fill="rgba(255,255,255,.9)">${esc(t)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#0A0A0A"/></linearGradient>
<radialGradient id="r" cx=".75" cy=".3" r=".6"><stop offset="0" stop-color="rgba(255,255,255,.18)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></radialGradient></defs>
<rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#r)"/>${text}</svg>`;
}

function start(port = 0, { user = 'demo', pass = 'demo', browser = false } = {}) {
  let base = '';
  const now = () => Math.floor(Date.now() / 1000);
  const img = (k, i, t, w, h) => `${base}/img/${k}${i}.svg?t=${encodeURIComponent(t)}&w=${w}&h=${h}`;

  function api(q) {
    const action = q.get('action');
    if (q.get('username') !== user || q.get('password') !== pass) {
      return action ? null : { user_info: { auth: 0 } };
    }
    const n = now();
    switch (action) {
      case null:
        return { user_info: { username: user, auth: 1, status: 'Active', exp_date: String(n + 35 * 86400), is_trial: '0', active_cons: '1', max_connections: '2' }, server_info: { timezone: 'America/Sao_Paulo' } };
      case 'get_live_categories':
        return [{ category_id: '1', category_name: 'Abertos' }, { category_id: '2', category_name: 'Esportes' }, { category_id: '3', category_name: 'Filmes e Séries' }];
      case 'get_live_streams':
        return channelNames.map((name, i) => ({ num: i + 1, name, stream_id: 100 + i, stream_icon: img('c', i, name, 320, 180), category_id: String((i % 3) + 1) }));
      case 'get_vod_categories':
        return [{ category_id: '10', category_name: 'Lançamentos' }, { category_id: '11', category_name: 'Ação' }, { category_id: '12', category_name: 'Drama' }];
      case 'get_vod_streams':
        return movieNames.map((name, i) => ({ name, stream_id: 200 + i, stream_icon: img('m', i, name, 300, 450), rating: String(5.5 + (i % 9) * 0.5), added: String(n - i * 86400 * 3), category_id: String(10 + (i % 3)), container_extension: 200 + i === MKV_MOVIE ? 'mkv' : 'mp4' }));
      case 'get_series_categories':
        return [{ category_id: '20', category_name: 'Policial' }, { category_id: '21', category_name: 'Drama' }];
      case 'get_series':
        return seriesNames.map((name, i) => ({ name, series_id: 300 + i, cover: img('s', i, name, 300, 450), plot: `Uma série envolvente sobre ${name}.`, genre: 'Drama', releaseDate: `202${i % 5}-01-01`, rating: String(7 + (i % 3)), last_modified: String(n - i * 86400), category_id: String(20 + (i % 2)) }));
      case 'get_vod_info': {
        const i = Math.max(0, Math.min(movieNames.length - 1, Number(q.get('vod_id')) - 200));
        const name = movieNames[i];
        return {
          info: { movie_image: img('m', i, name, 300, 450), backdrop_path: [img('b', i, name, 1280, 720)], plot: 'Quando tudo parece perdido, um grupo improvável precisa enfrentar o maior desafio de suas vidas nesta aventura emocionante.', genre: 'Ação, Aventura', director: 'Ana Ribeiro', cast: 'Carlos Lima, Júlia Prado, Rafael Torres', releasedate: '2024-05-10', duration: '01:58:00', rating: '7.8' },
          movie_data: { stream_id: 200 + i, name, container_extension: 200 + i === MKV_MOVIE ? 'mkv' : 'mp4', category_id: String(10 + (i % 3)) },
        };
      }
      case 'get_series_info': {
        const i = Math.max(0, Math.min(seriesNames.length - 1, Number(q.get('series_id')) - 300));
        const name = seriesNames[i];
        const episodes = {};
        for (const s of [1, 2]) {
          episodes[s] = [1, 2, 3, 4, 5].map((e) => ({ id: String(s * 100 + e), episode_num: e, title: `Episódio ${e}`, container_extension: 'mp4', season: s, info: { plot: 'Neste episódio, novas pistas surgem e tudo muda para a equipe.', duration: '00:45:00', movie_image: img('e', e, `T${s} E${e}`, 640, 360) } }));
        }
        return { info: { name, cover: img('s', i, name, 300, 450), plot: `Uma série envolvente sobre ${name}.`, genre: 'Drama', releaseDate: '2023', rating: '8.1', backdrop_path: [img('sb', i, name, 1280, 720)], cast: 'Marina Costa, Pedro Alves', director: 'Luís Martins' }, episodes };
      }
      case 'get_short_epg': {
        const id = Number(q.get('stream_id')) || 0;
        const limit = Number(q.get('limit')) || 4;
        const off = id % shows.length;
        let t = n - 60 * (10 + off * 7);
        const list = [];
        for (let k = 0; k < Math.max(limit, 8); k++) {
          const [title, min] = shows[(off + k) % shows.length];
          const s = t; t += min * 60;
          list.push({ title: Buffer.from(title).toString('base64'), description: Buffer.from(`Sinopse de ${title}: um programa imperdível para toda a família.`).toString('base64'), start_timestamp: String(s), stop_timestamp: String(t) });
        }
        return { epg_listings: list.slice(0, limit) };
      }
      default:
        return [];
    }
  }

  function sendFile(req, res, file, type) {
    const stat = fs.statSync(file);
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const s = m[1] ? Number(m[1]) : 0;
      const e = m[2] ? Number(m[2]) : stat.size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': e - s + 1, 'Content-Range': `bytes ${s}-${e}/${stat.size}`, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(file, { start: s, end: e }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(file).pipe(res);
    }
  }

  /** "Ao vivo": envia o .ts em ritmo de tempo real, sem parar. */
  const liveClock = {};
  function sendLive(res, { file = 'live.ts', dropAfterMs = 0 } = {}) {
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    const data = fs.readFileSync(path.join(MEDIA, file));
    if (dropAfterMs) setTimeout(() => { liveDrops++; res.destroy(); }, dropAfterMs);
    const secs = file === 'live-long.ts' ? 180 : 30;
    const bytesPerSec = data.length / secs;
    let pos = 0;
    if (dropAfterMs) {
      // Canal "de verdade": ao reconectar, continua do ponto atual da transmissão (relógio), não do começo.
      liveClock[file] = liveClock[file] || Date.now();
      pos = Math.floor((((Date.now() - liveClock[file]) / 1000) * bytesPerSec) / 188) * 188;
      if (pos >= data.length - bytesPerSec * 20) { liveClock[file] = Date.now(); pos = 0; }
      res.write(data.subarray(pos, pos + Math.floor(bytesPerSec * 3 / 188) * 188));
      pos += Math.floor(bytesPerSec * 3 / 188) * 188;
      const timer = setInterval(() => {
        const end = Math.min(data.length, pos + Math.floor(bytesPerSec / 4 / 188) * 188);
        res.write(data.subarray(pos, end));
        pos = end >= data.length ? 0 : end;
      }, 250);
      res.on('close', () => clearInterval(timer));
      return;
    }
    // Mandar uns segundos adiantado para o player começar logo
    const first = Math.floor(bytesPerSec * 3 / 188) * 188;
    res.write(data.subarray(0, first));
    pos = first;
    const timer = setInterval(() => {
      const chunk = Math.floor(bytesPerSec / 4 / 188) * 188;
      const end = Math.min(data.length, pos + chunk);
      res.write(data.subarray(pos, end));
      pos = end >= data.length ? 0 : end;
    }, 250);
    res.on('close', () => clearInterval(timer));
  }

  const seenAgents = new Set();
  const streamPaths = [];
  let liveDrops = 0;
  const blockedBrowser = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.endsWith('/player_api.php')) seenAgents.add(req.headers['user-agent']);
    // Modo navegador (teste da versão LG fora da TV): libera CORS e não bloqueia.
    if (browser) res.setHeader('Access-Control-Allow-Origin', '*');
    // Como muitos painéis reais: pedido com cara de navegador recebe 404.
    if (!browser && Object.keys(req.headers).some((h) => h.startsWith('sec-fetch') || h === 'accept-language' || h === 'origin')) {
      blockedBrowser.push(`${u.pathname} ${Object.keys(req.headers).join(',')}`);
      res.writeHead(404);
      res.end();
      return;
    }
    const p = u.pathname;
    try {
      if (p.endsWith('/player_api.php')) {
        const body = api(u.searchParams);
        if (body === null) { res.writeHead(401); res.end(); return; }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
        return;
      }
      if (p.startsWith('/img/')) {
        const kind = p.slice(5).replace(/\d+\.svg$/, '');
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        res.end(svg(u.searchParams.get('t') || '', Number(u.searchParams.get('w')) || 300, Number(u.searchParams.get('h')) || 450, kind === 'b' || kind === 'sb' ? 'b' : kind));
        return;
      }
      if (/^\/(live|movie|series)\//.test(p)) streamPaths.push(req.url);
      // Como os painéis reais: o usuário vem no caminho exatamente como é (com @), sem %40.
      const U = reEsc(user);
      const P = reEsc(pass);
      const live = new RegExp(`^/live/${U}/${P}/(\\d+)\\.(ts|m3u8)$`).exec(req.url.split('?')[0]);
      if (live) {
        const id = Number(live[1]);
        if (live[2] === 'ts') sendLive(res, { file: id === AC3_CHANNEL ? 'live-ac3.ts' : id === FLAKY_CHANNEL ? 'live-long.ts' : 'live.ts', dropAfterMs: id === FLAKY_CHANNEL ? 6000 : 0 });
        else { res.writeHead(302, { Location: '/hls/index.m3u8' }); res.end(); }
        return;
      }
      if (p.startsWith('/hls/')) {
        const f = path.join(MEDIA, 'hls', path.basename(p));
        sendFile(req, res, f, p.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t');
        return;
      }
      if (new RegExp(`^/(movie|series)/${U}/${P}/\\d+\\.mp4$`).test(req.url.split('?')[0])) {
        sendFile(req, res, path.join(MEDIA, 'movie.mp4'), 'video/mp4');
        return;
      }
      if (new RegExp(`^/(movie|series)/${U}/${P}/\\d+\\.mkv$`).test(req.url.split('?')[0])) {
        sendFile(req, res, path.join(MEDIA, 'movie-ac3.mkv'), 'video/x-matroska');
        return;
      }
      res.writeHead(404);
      res.end();
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });

  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    base = `http://127.0.0.1:${server.address().port}`;
    resolve({ url: base, seenAgents, blockedBrowser, streamPaths, get liveDrops() { return liveDrops; }, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) });
  }));
}

module.exports = { start };

if (require.main === module) {
  start(Number(process.argv[2]) || 8090).then((s) => console.log('Servidor de demonstração em', s.url, '(usuário demo / senha demo)'));
}
