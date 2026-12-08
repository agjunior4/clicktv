// Testa a versão LG (dist-webos/app) no Chromium, em 1280x720, usando só as teclas do controle:
// setas, OK (Enter), Voltar (Escape / código 461) e números.
//   node scripts/build-webos.js --no-ipk && node test/run-webos-tests.js
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const fake = require('./fake-server');

const APP = path.join(__dirname, '..', 'dist-webos', 'app', 'index.html');
const SHOTS = path.join(__dirname, 'screenshots-webos');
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
const focused = () => page.evaluate(() => {
  const a = document.activeElement;
  return a ? `${a.tagName.toLowerCase()}.${(a.className || '').toString().trim().replace(/\s+/g, '.')} ${(a.textContent || a.title || '').trim().slice(0, 40)}` : '';
});
async function press(key, n = 1) {
  for (let i = 0; i < n; i++) { await page.keyboard.press(key); await page.waitForTimeout(90); }
}
/** Anda com uma seta até o foco satisfazer a condição. */
async function moveUntil(key, cond, max = 25) {
  for (let i = 0; i < max; i++) {
    if (await page.evaluate(cond)) return;
    await press(key);
  }
  throw new Error(`não chegou com ${key}; foco em: ${await focused()}`);
}
/** Vai ao menu lateral e abre uma seção pelo título. */
async function goSection(title) {
  await moveUntil('ArrowLeft', () => !!document.activeElement.closest('.sidebar'));
  for (let i = 0; i < 12; i++) {
    const d = await page.evaluate((t) => {
      const items = [...document.querySelectorAll('.sidebar .nav-item')];
      return items.findIndex((b) => b.title === t) - items.indexOf(document.activeElement);
    }, title);
    if (d === 0) break;
    await press(d > 0 ? 'ArrowDown' : 'ArrowUp');
  }
  if (await page.evaluate(() => document.activeElement.title) !== title) throw new Error('não achou ' + title);
  await press('Enter');
}
async function waitPlaying(sel) {
  await page.waitForFunction((s) => { const v = document.querySelector(s); return v && v.currentTime > 0.3 && !v.paused; }, sel, { timeout: 20000 });
}
async function remoteKey(keyCode) {
  await page.evaluate((k) => {
    const ev = new KeyboardEvent('keydown', { keyCode: k, which: k, bubbles: true, cancelable: true });
    (document.activeElement || document.body).dispatchEvent(ev);
  }, keyCode);
  await page.waitForTimeout(120);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await fake.start(0, { browser: true });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--allow-file-access-from-files'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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

  await step('abre no login com o foco no servidor (modo TV)', async () => {
    await page.waitForSelector('.login');
    assert(await page.evaluate(() => document.body.classList.contains('tv')), 'sem classe tv');
    assert(await page.evaluate(() => document.activeElement.id === 'server'), 'foco: ' + await focused());
    await shot('01-login');
  });

  await step('login só com o controle (OK passa para o próximo campo)', async () => {
    await page.keyboard.type(server.url);
    await press('Enter');
    assert(await page.evaluate(() => document.activeElement.id === 'username'), 'foco após servidor: ' + await focused());
    await page.keyboard.type('demo');
    await press('Enter');
    await page.keyboard.type('demo');
    await press('Enter');
    assert(await page.evaluate(() => document.activeElement.type === 'submit'), 'foco após senha: ' + await focused());
    await press('Enter');
    await page.waitForSelector('.hero .btn.primary', { timeout: 20000 });
    await page.waitForFunction(() => document.activeElement && document.activeElement.matches('.hero .btn.primary'), null, { timeout: 5000 });
    await page.waitForTimeout(600);
    await shot('02-inicio');
  });

  await step('início: ↓ desce para as fileiras e → anda nos cartazes', async () => {
    await moveUntil('ArrowDown', () => !!document.activeElement.closest('.row-track'));
    const a = await focused();
    await press('ArrowRight', 2);
    const b = await focused();
    assert(a !== b, 'não andou para a direita');
    await page.waitForTimeout(300);
    await shot('03-fileiras-foco');
  });

  await step('menu lateral: ← chega no menu e abre "Ao vivo"', async () => {
    await goSection('Ao vivo');
    await page.waitForSelector('.channel-row');
  });

  await step('ao vivo: parar num canal mostra a prévia; OK abre tela cheia', async () => {
    await moveUntil('ArrowRight', () => document.activeElement.classList.contains('channel-row'));
    await press('ArrowDown');
    const id = await page.evaluate(() => document.activeElement.dataset.id);
    await waitPlaying('.preview-video');
    assert(await page.evaluate((i) => document.querySelector(`.channel-row[data-id="${i}"]`).classList.contains('playing'), id), 'canal focado não está tocando');
    await shot('04-ao-vivo');
    await press('Enter');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
  });

  await step('player ao vivo: ▲ troca canal, ◀ abre opções, ▶ abre lista, Voltar fecha', async () => {
    const t1 = await page.textContent('.p-title');
    await press('ArrowUp');
    await page.waitForFunction((t) => document.querySelector('.p-title').textContent !== t, t1);
    await waitPlaying('.player-video');
    await press('ArrowLeft');
    await page.waitForSelector('.p-menu:not(.hidden)');
    assert(await page.evaluate(() => document.activeElement.classList.contains('p-menu-item')), 'foco no menu: ' + await focused());
    // escolhe 4:3 com setas + OK
    await moveUntil('ArrowDown', () => document.activeElement.textContent.trim() === '4:3');
    await press('Enter');
    const ratio = await page.$eval('.player-video', (v) => v.clientWidth / v.clientHeight);
    assert(Math.abs(ratio - 4 / 3) < 0.03, 'proporção: ' + ratio);
    assert(await page.evaluate(() => document.activeElement.textContent.trim() === '4:3'), 'foco perdido após escolher: ' + await focused());
    await moveUntil('ArrowUp', () => document.activeElement.textContent.trim() === 'Original');
    await press('Enter');
    await shot('05-player-menu');
    await remoteKey(461); // Voltar do controle LG
    await page.waitForSelector('.p-menu.hidden', { state: 'attached' });
    await press('ArrowRight');
    await page.waitForSelector('.p-list:not(.hidden)');
    assert(await page.evaluate(() => document.activeElement.classList.contains('p-list-item')), 'foco na lista: ' + await focused());
    await press('ArrowDown');
    await press('Enter');
    await page.waitForSelector('.p-list.hidden', { state: 'attached' });
    await press('5');
    await press('Enter');
    await page.waitForFunction(() => document.querySelector('.p-title').textContent.includes('Música Já'));
    await remoteKey(461);
    await page.waitForSelector('.player', { state: 'detached' });
    await waitPlaying('.preview-video');
  });

  await step('canal que cai: o app reconecta sozinho, sem mostrar erro', async () => {
    await page.focus('.channel-row[data-id="101"]');
    await page.waitForTimeout(800);
    await press('Enter');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    await press('1');
    await press('0');
    await press('Enter');
    await page.waitForFunction(() => document.querySelector('.p-title').textContent.includes('Games Channel'));
    await waitPlaying('.player-video');
    const t0 = await page.$eval('.player-video', (v) => v.currentTime);
    const start = Date.now();
    let advanced = 0;
    let last = t0;
    while (Date.now() - start < 28000) {
      await page.waitForTimeout(1000);
      const t = await page.$eval('.player-video', (v) => v.currentTime);
      if (t > last) advanced += Math.min(t - last, 1.5);
      last = t;
    }
    assert(advanced > 18, `assistiu só ${advanced.toFixed(1)}s em 28s`);
    assert(await page.isHidden('.player-error'), 'mostrou erro');
    await remoteKey(461);
    await page.waitForSelector('.player', { state: 'detached' });
  });

  await step('filmes: abrir cartaz, assistir, ◀▶ pulam, ▼ opções, Voltar', async () => {
    await goSection('Filmes');
    await page.waitForSelector('.poster-card');
    await moveUntil('ArrowRight', () => document.activeElement.classList.contains('poster-card'));
    await shot('06-filmes');
    await press('Enter');
    await page.waitForSelector('.page-detail .details-actions .btn.primary');
    await page.waitForFunction(() => document.activeElement.matches('.details-actions .btn.primary'), null, { timeout: 5000 });
    await shot('07-detalhes');
    await press('Enter');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    const t0 = await page.$eval('.player-video', (v) => v.currentTime);
    await press('ArrowRight');
    const t1 = await page.$eval('.player-video', (v) => v.currentTime);
    assert(t1 > t0 + 5, `não avançou: ${t0} -> ${t1}`);
    await press('Enter');
    assert(await page.$eval('.player-video', (v) => v.paused), 'OK não pausou');
    await press('Enter');
    await press('ArrowDown');
    await page.waitForSelector('.p-menu:not(.hidden)');
    const titles = await page.$$eval('.p-menu-title', (e) => e.map((x) => x.textContent));
    assert(titles.includes('Velocidade') && titles.includes('Áudio'), 'seções: ' + titles);
    await page.waitForTimeout(300);
    await shot('08-player-filme-menu');
    await press('Escape');
    await press('Escape');
    await page.waitForSelector('.player', { state: 'detached' });
    assert(await page.evaluate(() => document.activeElement.matches('.details-actions .btn')), 'foco ao fechar o player: ' + await focused());
    await press('Escape');
    await page.waitForSelector('.page-detail', { state: 'detached' });
    assert(await page.evaluate(() => document.activeElement.classList.contains('poster-card')), 'foco ao voltar: ' + await focused());
  });

  await step('série: temporada, episódio e próximo episódio com o controle', async () => {
    await goSection('Séries');
    await page.waitForSelector('.poster-card');
    await moveUntil('ArrowRight', () => document.activeElement.classList.contains('poster-card'));
    await press('Enter');
    await page.waitForSelector('.episode');
    await moveUntil('ArrowDown', () => document.activeElement.classList.contains('episode'));
    await shot('09-serie');
    await press('Enter');
    await page.waitForSelector('.player');
    await waitPlaying('.player-video');
    await page.$eval('.player-video', (v) => { v.currentTime = v.duration - 1; });
    await page.waitForSelector('.p-next:not(.hidden)', { timeout: 15000 });
    assert(await page.evaluate(() => document.activeElement.closest('.p-next')), 'foco no próximo episódio: ' + await focused());
    const sub = await page.textContent('.p-subtitle');
    await press('Enter');
    await page.waitForFunction((s) => document.querySelector('.p-subtitle').textContent !== s, sub);
    await remoteKey(461);
    await page.waitForSelector('.player', { state: 'detached' });
    await remoteKey(461);
    await page.waitForSelector('.page-detail', { state: 'detached' });
  });

  await step('guia de TV: ↓ → andam pela grade', async () => {
    await goSection('Guia de TV');
    await page.waitForSelector('.g-prog.now');
    await moveUntil('ArrowRight', () => document.activeElement.classList.contains('g-prog') || document.activeElement.classList.contains('g-channel'));
    await moveUntil('ArrowRight', () => document.activeElement.classList.contains('g-prog'));
    await press('ArrowDown');
    await page.waitForFunction(() => document.querySelector('.guide-detail-title'));
    await shot('10-guia');
  });

  await step('conta: botões do controle e sair pede confirmação', async () => {
    await goSection('Conta');
    await page.waitForSelector('.account .btn.danger');
    assert((await page.textContent('.account')).includes('Botões do controle'), 'sem ajuda do controle');
    await moveUntil('ArrowRight', () => !document.activeElement.closest('.sidebar'));
    await moveUntil('ArrowDown', () => document.activeElement.textContent.includes('Atualizar listas'));
    await press('ArrowRight');
    assert(await page.evaluate(() => document.activeElement.classList.contains('danger')), 'foco: ' + await focused());
    await page.waitForTimeout(200);
    await shot('11-conta');
    await press('Enter');
    await page.waitForSelector('.dialog-backdrop');
    assert(await page.evaluate(() => document.activeElement.closest('.dialog')), 'foco fora do diálogo');
    await shot('12-confirmar');
    await remoteKey(461);
    await page.waitForSelector('.dialog-backdrop', { state: 'detached' });
    assert(await page.isVisible('.account'), 'saiu da conta sem confirmar');
  });

  await step('Voltar na tela principal: vai ao Início e depois pergunta se quer sair do app', async () => {
    await remoteKey(461);
    await page.waitForSelector('.page.home');
    await remoteKey(461);
    await page.waitForSelector('.dialog-backdrop');
    assert((await page.textContent('.dialog')).includes('Sair do Click TV'), 'texto do diálogo');
    await press('Escape');
    await page.waitForSelector('.dialog-backdrop', { state: 'detached' });
  });

  await step('dados ficam salvos ao reabrir o app', async () => {
    await page.reload();
    await page.waitForSelector('.hero .btn.primary', { timeout: 20000 });
  });

  await step('sem erros de JavaScript', async () => {
    assert(!errors.length, errors.join('\n'));
  });

  await browser.close();
  await server.close();
  const ok = results.filter((r) => r.ok).length;
  console.log(`\n${ok}/${results.length} testes da versão LG passaram. Capturas em ${SHOTS}`);
  process.exit(ok === results.length ? 0 : 1);
})();
