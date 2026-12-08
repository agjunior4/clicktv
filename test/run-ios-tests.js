// Testa a versão iPhone (dist-ios/www) no Chromium com tela e toque de iPhone.
//   node scripts/build-ios.js --web && node test/run-ios-tests.js
const path = require('path');
const fs = require('fs');
const { chromium, devices } = require('playwright');
const fake = require('./fake-server');

const APP = path.join(__dirname, '..', 'dist-ios', 'www', 'index.html');
const SHOTS = path.join(__dirname, 'screenshots-ios');
const results = [];
let page;

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name} (${Date.now() - t} ms)`);
  } catch (e) {
    results.push({ name, ok: false });
    console.log(`  ✗ ${name}\n      ${String(e.message || e).split('\n').slice(0, 6).join('\n      ')}`);
    try { await page.screenshot({ path: path.join(SHOTS, `FALHA-${name.replace(/[^\w]+/g, '-')}.png`) }); } catch {}
  }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const shot = (n) => page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
const tap = (sel) => page.tap(sel);
async function waitPlaying(sel) {
  await page.waitForFunction((s) => { const v = document.querySelector(s); return v && v.currentTime > 0.3 && !v.paused; }, sel, { timeout: 20000 });
}
/** Nada pode vazar para o lado (rolagem horizontal da página). */
async function noOverflow(where) {
  const o = await page.evaluate(() => {
    const W = window.innerWidth;
    const bad = [];
    document.querySelectorAll('.page-root:not(.covered) *, .sidebar *, .login *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > W + 1 && !el.closest('.row-track, .cat-list, .guide-scroll, .season-tabs, .hero-bg, .details-bg')) bad.push(`${el.className || el.tagName} ${Math.round(r.right)}`);
    });
    return bad.slice(0, 5);
  });
  assert(!o.length, `${where}: itens saindo da tela: ${o.join(' | ')}`);
}
async function showUi() {
  if (!(await page.evaluate(() => document.querySelector('.player').classList.contains('ui')))) await tap('.player-stage');
  await page.waitForSelector('.player.ui');
}
const tab = (title) => tap(`.sidebar .nav-item[title="${title}"]`);

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await fake.start(0, { browser: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 2 });
  page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(`file://${APP}`);

  await step('abertura animada da marca (5 s) e some sozinha', async () => {
    await page.waitForSelector('.intro svg', { state: 'attached' });
    assert(fs.existsSync(path.join(path.dirname(APP), 'audio', 'intro.m4a')), 'áudio da abertura ausente no pacote');
    await page.waitForTimeout(3300);
    await shot('00-abertura');
    await page.waitForSelector('.intro', { state: 'detached', timeout: 8000 });
  });

  await step('login no celular', async () => {
    await page.waitForSelector('.login');
    assert(await page.evaluate(() => document.body.classList.contains('phone')), 'sem classe phone');
    await noOverflow('login');
    await shot('01-login');
    await page.fill('#server', server.url);
    await page.fill('#username', 'demo');
    await page.fill('#password', 'demo');
    await tap('button[type=submit]');
    await page.waitForSelector('.hero .btn.primary', { timeout: 20000 });
  });

  await step('início: barra de abas embaixo e fileiras', async () => {
    await page.waitForTimeout(1200);
    const bar = await page.$eval('.sidebar', (e) => { const r = e.getBoundingClientRect(); return { top: r.top, h: r.height, w: r.width }; });
    const vh = page.viewportSize().height;
    assert(bar.w >= page.viewportSize().width - 1 && Math.abs(bar.top + bar.h - vh) < 2, 'barra de abas fora do lugar: ' + JSON.stringify(bar));
    const labels = await page.$$eval('.nav-short', (e) => e.map((x) => x.getBoundingClientRect().width > 0));
    assert(labels.every(Boolean) && labels.length === 8, 'rótulos curtos');
    await noOverflow('início');
    await shot('02-inicio');
    await page.evaluate(() => document.querySelector('.page-root').scrollTo(0, 500));
    await page.waitForTimeout(400);
    await shot('03-inicio-fileiras');
  });

  await step('ao vivo: toque toca a prévia, segundo toque abre tela cheia', async () => {
    await tab('Ao vivo');
    await page.waitForSelector('.channel-row');
    await noOverflow('ao vivo');
    await tap('.channel-row[data-id="102"]');
    await waitPlaying('.preview-video');
    await shot('04-ao-vivo');
    await tap('.channel-row[data-id="102"]');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
  });

  await step('player ao vivo: toque mostra controles, lista de canais e troca', async () => {
    await page.waitForTimeout(3600); // controles somem sozinhos
    await showUi();
    const t1 = await page.textContent('.p-title');
    await tap('.p-controls [title^="Próximo canal"]');
    await page.waitForFunction((t) => document.querySelector('.p-title').textContent !== t, t1);
    await tap('.p-controls [title^="Lista de canais"]');
    await page.waitForSelector('.p-list:not(.hidden)');
    await shot('05-player-lista');
    await tap('.p-list-item:nth-child(5)');
    await page.waitForFunction(() => document.querySelector('.p-title').textContent.includes('Música Já'));
    await tap('.p-list .p-menu-head .icon-btn');
    await tap('.p-top .icon-btn');
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('filmes: grade, detalhes e assistir', async () => {
    await tab('Filmes');
    await page.waitForSelector('.poster-card');
    await noOverflow('filmes');
    await shot('06-filmes');
    await tap('.poster-grid .poster-card:nth-child(3)');
    await page.waitForSelector('.page-detail .details-actions .btn.primary');
    await page.waitForTimeout(500);
    await noOverflow('detalhes');
    await shot('07-detalhes');
    await tap('.page-detail .details-actions .btn.primary');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
  });

  await step('player filme: arrastar a barra com o dedo e menu de opções', async () => {
    await showUi();
    const box = await page.$eval('.seek', (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
    const t0 = await page.$eval('.player-video', (v) => v.currentTime);
    // arrasto com ponteiro de toque (pointer events)
    await page.evaluate(({ x, y, w }) => {
      const seek = document.querySelector('.seek');
      const ev = (type, px, target) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: px, clientY: y, pointerType: 'touch', isPrimary: true }));
      ev('pointerdown', x + w * 0.2, seek);
      ev('pointermove', x + w * 0.5, window);
      ev('pointerup', x + w * 0.6, window);
    }, box);
    await page.waitForTimeout(300);
    const t1 = await page.$eval('.player-video', (v) => v.currentTime);
    const d = await page.$eval('.player-video', (v) => v.duration);
    assert(Math.abs(t1 - d * 0.6) < 3, `arrasto não posicionou: ${t0} -> ${t1} (dur ${d})`);
    await tap('.p-controls [title^="Áudio"]');
    await page.waitForSelector('.p-menu:not(.hidden)');
    const sheet = await page.$eval('.p-menu', (e) => { const r = e.getBoundingClientRect(); return { left: r.left, w: r.width }; });
    assert(sheet.left < 2 && sheet.w > 380, 'menu não abriu como painel de baixo: ' + JSON.stringify(sheet));
    await shot('08-player-opcoes');
    await tap('.p-menu .p-menu-head .icon-btn');
    await page.waitForSelector('.p-menu.hidden', { state: 'attached' });
    await page.waitForTimeout(300);
    await showUi();
    await tap('.p-top .icon-btn');
    await page.waitForSelector('.player', { state: 'detached' });
    await tap('.page-detail .back-btn');
    await page.waitForSelector('.page-detail', { state: 'detached' });
  });

  await step('séries: episódios', async () => {
    await tab('Séries');
    await page.waitForSelector('.poster-card');
    await tap('.poster-grid .poster-card:nth-child(1)');
    await page.waitForSelector('.episode');
    await page.waitForTimeout(400);
    await noOverflow('série');
    await page.evaluate(() => document.querySelector('.page-detail').scrollTo(0, 420));
    await page.waitForTimeout(300);
    await shot('09-serie');
    await tap('.page-detail .back-btn');
  });

  await step('guia, busca, minha lista e conta cabem na tela', async () => {
    await tab('Guia de TV');
    await page.waitForSelector('.g-prog.now');
    await shot('10-guia');
    await tab('Buscar');
    await page.fill('.search-input', 'noticias');
    await page.waitForSelector('.search-results .channel-tile, .search-results .poster-card', { timeout: 8000 });
    await noOverflow('busca');
    await shot('11-busca');
    await tab('Minha Lista');
    await page.waitForTimeout(400);
    await noOverflow('minha lista');
    await tab('Conta');
    await page.waitForSelector('.account .btn.danger');
    await noOverflow('conta');
    assert(!(await page.textContent('.account')).includes('Atalhos do teclado'), 'atalhos de teclado no celular');
    await shot('12-conta');
    await tap('.account .btn.danger');
    await page.waitForSelector('.dialog-backdrop');
    await page.waitForTimeout(400);
    await shot('13-sair');
    await tap('.dialog .btn.ghost');
    await page.waitForSelector('.dialog-backdrop', { state: 'detached' });
  });

  await step('celular deitado: player ocupa a tela', async () => {
    await page.setViewportSize({ width: 844, height: 390 });
    await tab('Ao vivo');
    await page.waitForSelector('.channel-row');
    await tap('.channel-row[data-id="101"]');
    await waitPlaying('.preview-video');
    await tap('.channel-row[data-id="101"]');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    await showUi();
    await shot('14-deitado-player');
    await tap('.p-top .icon-btn');
    await page.setViewportSize({ width: 390, height: 844 });
  });

  await step('sem erros de JavaScript', async () => { assert(!errors.length, errors.join('\n')); });

  await browser.close();
  await server.close();
  const ok = results.filter((r) => r.ok).length;
  console.log(`\n${ok}/${results.length} testes da versão iPhone passaram. Capturas em ${SHOTS}`);
  process.exit(ok === results.length ? 0 : 1);
})();
