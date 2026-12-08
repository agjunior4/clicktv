// Click TV para computador (macOS / Windows) — processo principal do Electron.
const { app, BrowserWindow, ipcMain, net, session, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');

const mediaServer = require('./media-server');

const isMac = process.platform === 'darwin';
// Mesma identificação do Click TV para Android/TV (os painéis já reconhecem este app).
const USER_AGENT = 'ClickTV/1.1 (Linux; Android TV)';

// Permite trocar a faixa de áudio de filmes (API audioTracks do Chromium).
app.commandLine.appendSwitch('enable-blink-features', 'AudioVideoTracks');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Pasta de dados alternativa (usada pelos testes automáticos).
if (process.env.CLICKTV_USER_DATA) app.setPath('userData', process.env.CLICKTV_USER_DATA);

if (!app.requestSingleInstanceLock()) app.quit();

// ---------------- Armazenamento local (sessão, favoritos, progresso...) ----------------

const storeFile = () => path.join(app.getPath('userData'), 'clicktv.json');
let storeData = null;
let saveTimer = null;

function loadStore() {
  if (storeData) return storeData;
  try {
    storeData = JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
  } catch {
    storeData = {};
  }
  return storeData;
}

function flushStore() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!storeData) return;
  const file = storeFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(storeData));
  fs.renameSync(tmp, file);
}

ipcMain.handle('store:all', () => loadStore());
ipcMain.handle('store:set', (_e, key, value) => {
  const data = loadStore();
  if (value === undefined || value === null) delete data[key];
  else data[key] = value;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushStore, 300);
  return true;
});

// ---------------- API Xtream Codes (feita aqui para não esbarrar em CORS) ----------------

function apiUrl(base, req) {
  const url = new URL(base.replace(/\/+$/, '') + '/player_api.php');
  url.searchParams.set('username', req.username);
  url.searchParams.set('password', req.password);
  if (req.action) url.searchParams.set('action', req.action);
  for (const [k, v] of Object.entries(req.params || {})) url.searchParams.set(k, String(v));
  return url.toString();
}

/**
 * Pedido HTTP igual ao do app Android (okhttp): só Host, User-Agent, Accept-Encoding e Connection.
 * Painéis IPTV costumam responder 404 a pedidos com cara de navegador (sec-fetch-*, accept-language).
 */
function plainGet(url, redirects = 5) {
  const http = require('http');
  const https = require('https');
  const zlib = require('zlib');
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.get(u, {
      headers: { 'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip', Connection: 'Keep-Alive' },
      timeout: 30000,
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        resolve(plainGet(new URL(res.headers.location, u).toString(), redirects - 1));
        return;
      }
      const gz = /gzip/i.test(res.headers['content-encoding'] || '');
      const stream = gz ? res.pipe(zlib.createGunzip()) : res;
      const chunks = [];
      stream.on('data', (c) => chunks.push(c));
      stream.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      stream.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { timeout: true })));
    req.on('error', reject);
  });
}

async function apiGet(url) {
  try {
    return await plainGet(url);
  } catch (e) {
    if (e.timeout) return { error: 'O servidor demorou demais para responder.' };
  }
  // Sem conexão direta (ex.: rede com proxy): tenta pela rede do sistema.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const resp = await net.fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: ctrl.signal });
    return { status: resp.status, text: await resp.text() };
  } catch {
    return { error: ctrl.signal.aborted
      ? 'O servidor demorou demais para responder.'
      : 'Não foi possível conectar ao servidor. Verifique o endereço e a sua internet.' };
  } finally {
    clearTimeout(timer);
  }
}

ipcMain.handle('xtream:call', async (_e, req) => {
  // Se o endereço veio com caminho a mais (ex.: link de lista colado), tenta também só domínio:porta.
  const bases = [req.server];
  try {
    const origin = new URL(req.server).origin;
    if (origin !== req.server.replace(/\/+$/, '')) bases.push(origin);
  } catch {}

  let resp;
  let base;
  for (base of bases) {
    resp = await apiGet(apiUrl(base, req));
    if (resp.error) return { error: resp.error };
    if (resp.status !== 404) break;
  }
  if (resp.status !== 200) log('api', req.action || 'login', 'status', resp.status);
  if (resp.status === 401 || resp.status === 403) return { error: `Acesso negado pelo servidor (${resp.status}). Confira usuário e senha.`, auth: true };
  if (resp.status === 404) {
    return { error: 'Servidor respondeu com erro 404: o endereço não parece ser de um servidor Xtream. Use o mesmo endereço que funciona na TV ou no celular (ex.: http://servidor.com:8080).' };
  }
  if (resp.status < 200 || resp.status >= 300) return { error: `Servidor respondeu com erro ${resp.status}.` };
  const text = (resp.text || '').replace(/^﻿/, '').trim();
  if (!text) return { error: 'Resposta vazia do servidor.' };
  let data;
  try { data = JSON.parse(text); } catch {
    return { error: 'Resposta inválida. Verifique se o endereço do servidor está correto.' };
  }
  return base !== req.server ? { data, server: base } : { data };
});

// ---------------- Diagnóstico (últimos eventos, para o usuário copiar na tela Conta) ----------------
const logLines = [];
function log(...parts) {
  const line = `${new Date().toISOString().slice(11, 19)} ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}`;
  logLines.push(line.replace(/(\/(?:live|movie|series)\/)[^/]+\/[^/]+\//g, '$1***/***/').replace(/(username|password)=[^&\s]+/g, '$1=***'));
  if (logLines.length > 300) logLines.shift();
}
ipcMain.handle('app:log', (_e, line) => { if (line) log('ui', String(line).slice(0, 500)); return logLines.join('\n'); });

let media = null;
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  platform: process.platform,
  mediaBase: media ? media.base : null,
  ffmpeg: media ? media.hasFfmpeg() : false,
}));
ipcMain.handle('app:open-external', (_e, url) => {
  if (/^https?:\/\//i.test(url)) shell.openExternal(url);
});
ipcMain.handle('win:fullscreen', (e, on) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return false;
  win.setFullScreen(on === undefined ? !win.isFullScreen() : !!on);
  return win.isFullScreen();
});

// ---------------- Janela ----------------

function configureSession() {
  const ses = session.defaultSession;
  ses.setUserAgent(USER_AGENT);
  // Os players (mpegts.js / hls.js) baixam o vídeo pelo navegador interno: libera CORS
  // nas respostas dos servidores IPTV, que normalmente não mandam esse cabeçalho.
  // Vídeos e imagens: tira os cabeçalhos de navegador, para o servidor ver o mesmo pedido do Android.
  ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    const headers = {};
    for (const [k, v] of Object.entries(details.requestHeaders)) {
      const key = k.toLowerCase();
      if (key.startsWith('sec-') || key === 'origin' || key === 'referer' || key === 'accept-language') continue;
      headers[k] = v;
    }
    cb({ requestHeaders: headers });
  });
  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, cb) => {
    const headers = {};
    for (const [k, v] of Object.entries(details.responseHeaders || {})) {
      if (!k.toLowerCase().startsWith('access-control-')) headers[k] = v;
    }
    headers['Access-Control-Allow-Origin'] = ['*'];
    headers['Access-Control-Allow-Headers'] = ['*'];
    headers['Access-Control-Expose-Headers'] = ['*'];
    cb({ responseHeaders: headers });
  });
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'fullscreen'));
}

let mainWindow = null;

function createWindow() {
  const bounds = loadStore().windowBounds || {};
  mainWindow = new BrowserWindow({
    width: bounds.width || 1360,
    height: bounds.height || 840,
    x: bounds.x,
    y: bounds.y,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: '#090909',
    title: 'Click TV',
    show: false,
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 18 },
    autoHideMenuBar: !isMac,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  if (bounds.maximized) mainWindow.maximize();

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });
  mainWindow.on('enter-full-screen', () => mainWindow.webContents.send('win:fullscreen', true));
  mainWindow.on('leave-full-screen', () => mainWindow.webContents.send('win:fullscreen', false));
  mainWindow.on('close', () => {
    const data = loadStore();
    data.windowBounds = { ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() };
    flushStore();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
}

function buildMenu() {
  const template = [
    ...(isMac ? [{
      label: 'Click TV',
      submenu: [
        { role: 'about', label: 'Sobre o Click TV' },
        { type: 'separator' },
        { role: 'hide', label: 'Ocultar Click TV' },
        { role: 'hideOthers', label: 'Ocultar outros' },
        { role: 'unhide', label: 'Mostrar tudo' },
        { type: 'separator' },
        { role: 'quit', label: 'Sair do Click TV' },
      ],
    }] : []),
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar tudo' },
      ],
    },
    {
      label: 'Visualizar',
      submenu: [
        { role: 'togglefullscreen', label: 'Tela cheia' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Tamanho original' },
        { role: 'zoomIn', label: 'Aumentar' },
        { role: 'zoomOut', label: 'Diminuir' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }]),
      ],
    },
    {
      label: 'Janela',
      submenu: [
        { role: 'minimize', label: 'Minimizar' },
        { role: 'zoom', label: 'Zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front', label: 'Trazer tudo para a frente' }] : [{ role: 'close', label: 'Fechar' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  app.setAboutPanelOptions({ applicationName: 'Click TV', applicationVersion: app.getVersion(), copyright: 'Reprodutor de IPTV' });
  configureSession();
  buildMenu();
  media = mediaServer.create({ userAgent: USER_AGENT, ffmpegPath: mediaServer.findFfmpeg(app), log });
  media.start().then((base) => log('media', 'pronto em', base, media.hasFfmpeg() ? 'com FFmpeg' : 'sem FFmpeg')).finally(createWindow);
  app.on('activate', () => { if (!mainWindow) createWindow(); });
});

app.on('window-all-closed', () => {
  flushStore();
  app.quit();
});
app.on('before-quit', () => { flushStore(); if (media) media.stop(); });
