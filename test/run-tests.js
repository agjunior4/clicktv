// Testes de ponta a ponta: abre o app de verdade (Electron) contra o servidor de demonstração.
// Uso: xvfb-run -a -s "-screen 0 1920x1080x24" node test/run-tests.js [pasta-de-capturas]
const { _electron: electron } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');
const fake = require('./fake-server');

const ROOT = path.join(__dirname, '..');
const SHOTS = process.argv[2] || path.join(ROOT, 'test', 'screenshots');
const results = [];
let app;
let page;

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: e });
    console.log(`  ✗ ${name}\n      ${String(e.message || e).split('\n').slice(0, 6).join('\n      ')}`);
    try { await page.screenshot({ path: path.join(SHOTS, `FALHA-${name.replace(/[^\w]+/g, '-')}.png`) }); } catch {}
    // Fecha o player/detalhes para não atrapalhar os próximos testes.
    try { for (let i = 0; i < 3; i++) await page.keyboard.press('Escape'); } catch {}
  }
}

function assert(cond, msg) { if (!cond) throw new Error(msg); }
const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera o vídeo (selector) avançar de fato. */
async function waitPlaying(selector, minTime = 0.8, timeout = 20000) {
  await page.waitForFunction(([sel, min]) => {
    const v = document.querySelector(sel);
    return v && !v.paused && v.currentTime > min && v.readyState >= 2;
  }, [selector, minTime], { timeout });
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await fake.start();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'clicktv-test-'));
  fs.writeFileSync(path.join(userData, 'clicktv.json'), JSON.stringify({ windowBounds: { x: 0, y: 0, width: 1440, height: 900 } }));

  app = await electron.launch({
    executablePath: require('electron'),
    args: [ROOT, '--no-sandbox', '--force-device-scale-factor=1', '--autoplay-policy=no-user-gesture-required'],
    env: { ...process.env, CLICKTV_USER_DATA: userData, NODE_OPTIONS: '' },
  });
  page = await app.firstWindow();
  page.on('pageerror', (e) => console.log('    [erro na página]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('    [console]', m.text()); });
  await step('abertura animada da marca (5 s) e some sozinha', async () => {
    await page.waitForSelector('.intro svg', { state: 'attached' });
    // Electron toca AAC: confere que a locução+trilha carrega e tem ~5 s.
    const dur = await page.evaluate(() => new Promise((ok) => { const a = new Audio('audio/intro.m4a'); a.onloadedmetadata = () => ok(a.duration); a.onerror = () => ok(-1); }));
    assert(dur > 4.5 && dur < 5.5, 'áudio da abertura não carregou: ' + dur);
    await page.waitForTimeout(3300);
    await shot('00-abertura');
    await page.waitForSelector('.intro', { state: 'detached', timeout: 8000 });
  });

  await page.waitForSelector('.login');

  await step('login: senha errada mostra erro', async () => {
    await page.fill('#server', server.url);
    await page.fill('#username', 'demo');
    await page.fill('#password', 'errada');
    await page.click('button[type=submit]');
    await page.waitForFunction(() => document.querySelector('.form-error').textContent.includes('inválidos'));
    await shot('01-login');
  });

  await step('login: link M3U preenche usuário e senha', async () => {
    await page.fill('#username', '');
    await page.fill('#password', '');
    await page.fill('#server', `${server.url}/get.php?username=demo&password=demo&type=m3u_plus`);
    await page.press('#server', 'Tab');
    assert(await page.inputValue('#username') === 'demo', 'usuário não preenchido');
    assert(await page.inputValue('#password') === 'demo', 'senha não preenchida');
    assert(await page.inputValue('#server') === server.url, 'servidor não normalizado: ' + await page.inputValue('#server'));
  });

  await step('login certo abre o início com destaque', async () => {
    await page.click('button[type=submit]');
    await page.waitForSelector('.hero-title');
    const title = await page.textContent('.hero-title');
    assert(title === 'Horizonte Perdido', 'destaque inesperado: ' + title);
    await page.waitForSelector('.shelf h2');
    const rows = await page.$$eval('.shelf h2', (els) => els.map((e) => e.textContent));
    assert(rows.includes('Lançamentos em filmes') && rows.includes('Séries atualizadas'), 'fileiras: ' + rows.join(', '));
    await wait(1200);
    await shot('02-inicio');
  });

  await step('ao vivo: clique toca a prévia (MPEG-TS)', async () => {
    await page.click('.nav-item[title="Ao vivo"]');
    await page.waitForSelector('.channel-row');
    const count = await page.$$eval('.channel-row', (r) => r.length);
    assert(count === 12, 'canais: ' + count);
    await page.click('.channel-row[data-id="101"]');
    await waitPlaying('.preview-video');
    await page.waitForSelector('.epg-item.now');
    await wait(500);
    await shot('03-ao-vivo');
  });

  await step('ao vivo: favoritar canal e filtrar categoria Favoritos', async () => {
    await page.hover('.channel-row[data-id="102"]');
    await page.click('.channel-row[data-id="102"] .star-btn');
    await page.click('.cat-item[data-id="__fav"]');
    await page.waitForFunction(() => document.querySelectorAll('.channel-row').length === 1);
    await page.click('.cat-item[data-id="__all"]');
    await page.waitForFunction(() => document.querySelectorAll('.channel-row').length === 12);
  });

  await step('tela cheia: abre player, troca canal com ↑ e menu de formato 4:3', async () => {
    await page.dblclick('.channel-row[data-id="101"]');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    const t1 = await page.textContent('.p-title');
    await page.keyboard.press('ArrowUp');
    await page.waitForFunction((t) => document.querySelector('.p-title').textContent !== t, t1);
    const t2 = await page.textContent('.p-title');
    assert(t2.includes('Cine Max HD'), 'canal após ↑: ' + t2);
    await waitPlaying('.player-video');
    await page.keyboard.press('o');
    await page.waitForSelector('.p-menu:not(.hidden) .p-menu-item');
    const titles = await page.$$eval('.p-menu-title', (e) => e.map((x) => x.textContent));
    assert(titles.includes('Formato da tela') && titles.includes('Áudio') && titles.includes('Legendas'), 'seções: ' + titles);
    assert(!titles.includes('Velocidade'), 'ao vivo não deveria ter velocidade');
    await page.click('.p-menu-item:has-text("4:3")');
    const ratio = await page.$eval('.player-video', (v) => v.clientWidth / v.clientHeight);
    assert(Math.abs(ratio - 4 / 3) < 0.02, 'proporção 4:3 não aplicada: ' + ratio);
    await page.mouse.move(700, 400);
    await shot('04-player-menu');
    await page.click('.p-menu-item:has-text("Original")');
    await page.keyboard.press('Escape'); // fecha menu
    await page.waitForSelector('.p-menu.hidden', { state: 'attached' });
    await page.keyboard.press('l');
    await page.waitForSelector('.p-list:not(.hidden) .p-list-item.active');
    await page.keyboard.press('Escape');
    await page.keyboard.press('5');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.p-title').textContent.includes('Música Já'));
    await page.keyboard.press('Escape'); // sai do player
    await page.waitForSelector('.player', { state: 'detached' });
    await waitPlaying('.preview-video');
  });

  await step('guia de TV: grade com programação e "agora"', async () => {
    await page.click('.nav-item[title="Guia de TV"]');
    await page.waitForSelector('.g-prog.now');
    const rows = await page.$$eval('.g-row:not(.g-header)', (r) => r.length);
    assert(rows === 12, 'linhas do guia: ' + rows);
    await page.hover('.g-row[data-idx="1"] .g-prog.now');
    await page.waitForFunction(() => document.querySelector('.guide-detail-title'));
    await wait(400);
    await shot('05-guia');
    await page.click('.g-row[data-idx="1"] .g-prog.now');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('filmes: grade, filtro e ordenação', async () => {
    await page.click('.nav-item[title="Filmes"]');
    await page.waitForSelector('.poster-grid .poster-card');
    assert(await page.$$eval('.poster-grid .poster-card', (c) => c.length) === 20, 'deveria haver 20 filmes');
    await page.fill('.catalog-tools .input', 'lisboa');
    await page.waitForFunction(() => document.querySelectorAll('.poster-grid .poster-card').length === 1);
    await page.fill('.catalog-tools .input', '');
    await page.waitForFunction(() => document.querySelectorAll('.poster-grid .poster-card').length === 20);
    await page.selectOption('.catalog-tools select', 'az');
    const first = await page.textContent('.poster-grid .poster-card .poster-title');
    assert(first === 'A Grande Virada', 'A–Z começou com ' + first);
    await page.selectOption('.catalog-tools select', 'recent');
    await page.click('.cat-item:has-text("Drama")');
    await page.waitForFunction(() => document.querySelectorAll('.poster-grid .poster-card').length === 6);
    await page.click('.cat-item:has-text("Todos os filmes")');
    await wait(800);
    await shot('06-filmes');
  });

  await step('filme: detalhes, assistir, áudio, velocidade e continuar', async () => {
    await page.click('.poster-card:has-text("Noite em Lisboa")');
    await page.waitForSelector('.details-title');
    assert(await page.textContent('.details-title') === 'Noite em Lisboa', 'título dos detalhes');
    await wait(600);
    await shot('07-filme-detalhes');
    await page.click('.details-actions .btn.primary');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video', 1);
    await page.keyboard.press('o');
    await page.waitForSelector('.p-menu:not(.hidden)');
    const audio = await page.$$eval('.p-menu-section', (s) => {
      const sec = s.find((x) => x.querySelector('.p-menu-title').textContent === 'Áudio');
      return [...sec.querySelectorAll('.p-menu-item')].map((i) => i.textContent);
    });
    assert(audio.length === 2, 'faixas de áudio: ' + JSON.stringify(audio));
    await page.click('.p-menu-item:has-text("Inglês")');
    const enabled = await page.$eval('.player-video', (v) => [v.audioTracks[0].enabled, v.audioTracks[1].enabled]);
    assert(!enabled[0] && enabled[1], 'faixa em inglês não ativou: ' + enabled);
    await page.click('.p-menu-item:has-text("1,5x")');
    assert(await page.$eval('.player-video', (v) => v.playbackRate) === 1.5, 'velocidade 1,5x');
    await page.keyboard.press('Escape');
    const before = await page.$eval('.player-video', (v) => v.currentTime);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const after = await page.$eval('.player-video', (v) => v.currentTime);
    assert(after - before >= 15, `avançar 20 s: ${before} -> ${after}`);
    await page.mouse.move(600, 500);
    await wait(300);
    await shot('08-player-filme');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
    await page.waitForSelector('.details-actions .btn.primary:has-text("Continuar de")');
  });

  await step('filme: Minha Lista', async () => {
    await page.click('.details-actions .btn.ghost:has-text("Minha Lista")');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.page-detail', { state: 'detached' });
  });

  await step('início mostra "Continuar assistindo"', async () => {
    await page.click('.nav-item[title="Início"]');
    await page.waitForSelector('.shelf h2:has-text("Continuar assistindo")');
    await page.waitForSelector('.shelf h2:has-text("Canais assistidos recentemente")');
  });

  await step('série: temporadas, episódio e próximo episódio', async () => {
    await page.click('.nav-item[title="Séries"]');
    await page.waitForSelector('.poster-grid .poster-card');
    await page.click('.poster-card:has-text("Reino Distante")');
    await page.waitForSelector('.episode');
    assert(await page.$$eval('.season-tabs .tab', (t) => t.length) === 2, 'temporadas');
    await page.click('.season-tabs .tab:has-text("Temporada 2")');
    await page.waitForFunction(() => document.querySelector('.episode .episode-title').textContent.includes('1. Episódio 1'));
    await wait(500);
    await shot('09-serie');
    await page.click('.season-tabs .tab:has-text("Temporada 1")');
    await page.click('.episode >> nth=4'); // T1 E5
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    assert((await page.textContent('.p-subtitle')).startsWith('T1 E5'), 'episódio aberto');
    await page.keyboard.press('n');
    await page.waitForFunction(() => document.querySelector('.p-subtitle').textContent.startsWith('T2 E1'));
    await waitPlaying('.player-video');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('busca sem acento encontra canais, filmes e séries', async () => {
    await page.click('.nav-item[title="Buscar"]');
    await page.waitForSelector('.search-input');
    await page.fill('.search-input', 'musica');
    await page.waitForSelector('.search-section h2:has-text("Canais")');
    await page.fill('.search-input', 'reino');
    await page.waitForSelector('.search-section h2:has-text("Séries")');
    await page.fill('.search-input', 'o');
    await page.fill('.search-input', 'cidade');
    await page.waitForSelector('.search-section .poster-card:has-text("Cidade de Neon")');
    await wait(600);
    await shot('10-busca');
  });

  await step('minha lista', async () => {
    await page.click('.nav-item[title="Minha Lista"]');
    await page.waitForSelector('.favorites .channel-tile:has-text("Cine Max HD")');
    await page.waitForSelector('.favorites .poster-card:has-text("Noite em Lisboa")');
    await wait(500);
    await shot('11-minha-lista');
  });

  await step('conta e formato HLS dos canais', async () => {
    await page.click('.nav-item[title="Conta"]');
    await page.waitForSelector('.field-value.ok');
    await shot('12-conta');
    await page.click('.option:has-text("HLS")');
    await page.click('.nav-item[title="Ao vivo"]');
    await page.waitForSelector('.channel-row');
    await page.click('.channel-row[data-id="100"]');
    await waitPlaying('.preview-video');
    await page.click('.nav-item[title="Conta"]');
    await page.click('.option:has-text("MPEG-TS")');
  });

  await step('sessão fica salva ao reabrir', async () => {
    await app.close();
    app = await electron.launch({
      executablePath: require('electron'),
      args: [ROOT, '--no-sandbox', '--force-device-scale-factor=1'],
      env: { ...process.env, CLICKTV_USER_DATA: userData, NODE_OPTIONS: '' },
    });
    page = await app.firstWindow();
    await page.keyboard.press('Escape'); // pula a abertura
    await page.waitForSelector('.intro', { state: 'detached', timeout: 8000 });
    await page.waitForSelector('.hero-title');
    await page.waitForSelector('.shelf h2:has-text("Continuar assistindo")');
  });

  await step('sair volta ao login', async () => {
    await page.click('.nav-item[title="Conta"]');
    await page.click('.btn.danger');
    await page.waitForSelector('.dialog-backdrop');
    await page.click('.dialog .btn.danger');
    await page.waitForSelector('.login');
    assert(await page.inputValue('#server') === server.url, 'servidor lembrado');
  });

  await step('login com caminho extra no endereço e identificação do app', async () => {
    await page.fill('#server', `${server.url}/lista/extra`);
    await page.fill('#username', 'demo');
    await page.fill('#password', 'demo');
    await page.click('button[type=submit]');
    await page.waitForSelector('.hero-title');
    const agents = [...server.seenAgents];
    assert(agents.length === 1 && agents[0] === 'ClickTV/1.1 (Linux; Android TV)', 'User-Agent: ' + agents.join(' | '));
    assert(server.blockedBrowser.length === 0, 'pedidos com cabeçalho de navegador: ' + server.blockedBrowser.slice(0, 5).join(' | '));
  });

  // ---------------- Reprodução difícil (como nos painéis reais) ----------------
  const hard = await fake.start(0, { user: 'tv@demo', pass: 'demo' });
  const audioOf = () => page.$eval('.player-video, .preview-video', (v) => v.webkitAudioDecodedByteCount);

  await step('usuário com @: login e vídeo com o link igual ao do Android', async () => {
    await page.click('.nav-item[title="Conta"]');
    await page.click('.btn.danger');
    await page.click('.dialog .btn.danger');
    await page.waitForSelector('.login');
    await page.fill('#server', hard.url);
    await page.fill('#username', 'tv@demo');
    await page.fill('#password', 'demo');
    await page.click('button[type=submit]');
    await page.waitForSelector('.hero-title');
    await page.click('.nav-item[title="Ao vivo"]');
    await page.click('.channel-row[data-id="101"]');
    await waitPlaying('.preview-video');
    const paths = hard.streamPaths.join(' ');
    assert(paths.includes('/live/tv@demo/demo/101.ts') && !paths.includes('%40'), 'links de vídeo: ' + paths);
    assert(hard.blockedBrowser.length === 0, 'pedidos de navegador: ' + hard.blockedBrowser.slice(0, 3).join(' | '));
  });

  await step('canal instável: servidor derruba e o app reconecta sozinho', async () => {
    await page.dblclick('.channel-row[data-id="109"]');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    const t0 = await page.$eval('.player-video', (v) => v.currentTime);
    await wait(16000);
    const t1 = await page.$eval('.player-video', (v) => v.currentTime);
    assert(hard.liveDrops >= 2, 'servidor não derrubou: ' + hard.liveDrops);
    assert(t1 - t0 > 12, `vídeo parou: ${t0} -> ${t1}`);
    assert(await page.isHidden('.player-error'), 'mostrou erro');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('canal com áudio AC3: converte e toca com som', async () => {
    await page.dblclick('.channel-row[data-id="111"]');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video', 1.5, 30000);
    await page.waitForFunction(() => document.querySelector('.player-video').webkitAudioDecodedByteCount > 0, null, { timeout: 15000 })
      .catch(async () => { throw new Error('sem áudio decodificado\n' + (await page.evaluate(() => window.native.log())).split('\n').slice(-12).join('\n')); });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('filme MKV com áudio AC3: toca, avança, troca de faixa', async () => {
    await page.click('.nav-item[title="Filmes"]');
    await page.click('.poster-card:has-text("Velocidade Máxima 3")');
    await page.waitForSelector('.details-actions .btn.primary');
    await page.click('.details-actions .btn.primary');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video', 1, 30000);
    await wait(1500);
    assert(await audioOf() > 0, 'sem áudio decodificado');
    await page.mouse.move(600, 500);
    const dur = await page.textContent('.time-dur');
    assert(dur === '0:40', 'duração: ' + dur);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => { const t = document.querySelector('.time-cur').textContent.split(':'); return Number(t[0]) * 60 + Number(t[1]) >= 20; }, null, { timeout: 20000 });
    await waitPlaying('.player-video', 0.5, 20000);
    await page.keyboard.press('o');
    await page.waitForSelector('.p-menu:not(.hidden)');
    const audio = await page.$$eval('.p-menu-section', (s) => {
      const sec = s.find((x) => x.querySelector('.p-menu-title').textContent === 'Áudio');
      return sec ? [...sec.querySelectorAll('.p-menu-item')].map((i) => i.textContent) : [];
    });
    assert(audio.length === 2, 'faixas: ' + JSON.stringify(audio));
    await page.click('.p-menu-item:has-text("Inglês")');
    await page.keyboard.press('Escape');
    await waitPlaying('.player-video', 0.5, 20000);
    await page.mouse.move(610, 500);
    const cur = await page.textContent('.time-cur');
    assert(Number(cur.split(':')[1]) >= 20, 'trocar áudio voltou ao início: ' + cur);
    await shot('19-filme-mkv-ac3');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('diagnóstico na tela Conta (sem senha)', async () => {
    const log = await page.evaluate(() => window.native.log());
    assert(log.includes('convertendo'), 'diagnóstico sem eventos: ' + log.slice(-300));
    assert(!log.includes('tv@demo/demo'), 'senha no diagnóstico');
  });
  await hard.close();

  await app.close();
  await server.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} testes passaram. Capturas em ${SHOTS}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  try { await app.close(); } catch {}
  process.exit(1);
});
