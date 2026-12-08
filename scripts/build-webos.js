#!/usr/bin/env node
// Monta a versão para TV LG (webOS) a partir do MESMO código da versão Mac (src/).
//   node scripts/build-webos.js            -> dist-webos/app + entrega/ClickTV-<versão>-LG-webOS.ipk
//   node scripts/build-webos.js --no-ipk   -> só a pasta (para testar no navegador)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist-webos');
const APP = path.join(OUT, 'app');
const SERVICE = path.join(ROOT, 'webos', 'service');
const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;
const APP_ID = 'br.com.clicktv';
// A TV mostra o app em 1280x720 ampliado para a tela toda (textos e botões ficam bons de ler no sofá).
const VW = 1280;
const VH = 720;

function rm(p) { fs.rmSync(p, { recursive: true, force: true }); }
function mkdir(p) { fs.mkdirSync(p, { recursive: true }); }

// ---------------- CSS: equivalentes para o Chromium antigo das TVs ----------------

function px(v) {
  v = v.trim();
  let m = /^(-?[\d.]+)px$/.exec(v);
  if (m) return Number(m[1]);
  m = /^(-?[\d.]+)vw$/.exec(v);
  if (m) return (Number(m[1]) * VW) / 100;
  m = /^(-?[\d.]+)vh$/.exec(v);
  if (m) return (Number(m[1]) * VH) / 100;
  return null;
}

function legacyCss(css) {
  // :focus-visible derruba a regra inteira em navegadores antigos.
  css = css.replace(/:focus-visible/g, ':focus');

  // inset: a b c d -> top/right/bottom/left
  css = css.replace(/(^|[;{\s])inset:\s*([^;}]+)/g, (all, pre, val) => {
    const p = val.trim().replace(/\s*!important/, '').split(/\s+/);
    const [t, r = t, b = t, l = r] = p;
    return `${pre}top: ${t}; right: ${r}; bottom: ${b}; left: ${l}`;
  });

  // clamp()/min()/max(): valor fixo antes (na tela de 1280x720), o original fica para TVs novas.
  css = css.replace(/(^|[;{\s])([a-z-]+):\s*((?:clamp|min|max)\([^;}]*\))/g, (all, pre, prop, val) => {
    const fn = /^(clamp|min|max)\((.*)\)$/.exec(val.trim());
    const args = fn[2].split(',').map(px);
    if (args.some((a) => a === null)) return all;
    let v;
    if (fn[1] === 'clamp') v = Math.min(args[2], Math.max(args[0], args[1]));
    else v = fn[1] === 'min' ? Math.min(...args) : Math.max(...args);
    return `${pre}${prop}: ${Math.round(v)}px; ${prop}: ${val}`;
  });

  const extra = [];
  const rules = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = ruleRe.exec(css))) {
    const sel = m[1].trim();
    if (!sel || sel.startsWith('@') || /^(from|to|\d+%)/.test(sel)) continue;
    const decl = {};
    m[2].split(';').forEach((d) => {
      const i = d.indexOf(':');
      if (i > 0) decl[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    });
    rules.push({ sel, decl });
  }
  const bySel = (s, prop) => {
    for (let i = rules.length - 1; i >= 0; i--) if (rules[i].sel === s && rules[i].decl[prop]) return rules[i].decl[prop];
    return null;
  };

  // aspect-ratio (Chromium 88+): truque do padding-top. Os filhos desses blocos já são absolutos.
  const ar = [];
  for (const { sel, decl } of rules) {
    if (!decl['aspect-ratio']) continue;
    const [w, h] = decl['aspect-ratio'].split('/').map((x) => Number(x.trim()));
    if (!w || !h) continue;
    ar.push(`${sel} { height: 0 !important; padding-top: ${((h / w) * 100).toFixed(4)}%; }`);
  }
  if (ar.length) extra.push(`@supports not (aspect-ratio: 1 / 1) {\n${ar.join('\n')}\n}`);

  // gap em flexbox (Chromium 84+): margens entre os filhos quando o corpo tem .no-flex-gap.
  for (const { sel, decl } of rules) {
    const gap = decl.gap || decl['column-gap'] || decl['row-gap'];
    if (!gap || /^0(px)?$/.test(gap)) continue;
    const parts = sel.split(',').map((s) => s.trim());
    for (const s of parts) {
      const display = decl.display || bySel(s, 'display') || (s === '.gap' ? 'flex' : '');
      if (!/flex/.test(display)) continue;
      const dir = decl['flex-direction'] || bySel(s, 'flex-direction') || 'row';
      const wrap = /wrap/.test(decl['flex-wrap'] || bySel(s, 'flex-wrap') || '');
      const g = gap.split(/\s+/);
      const rowGap = decl['row-gap'] || g[0];
      const colGap = decl['column-gap'] || g[1] || g[0];
      const base = `body.no-flex-gap ${s}`;
      if (wrap) extra.push(`${base} > * { margin-right: ${colGap}; margin-bottom: ${rowGap}; }`);
      else if (/column/.test(dir)) extra.push(`${base} > * + * { margin-top: ${rowGap}; }`);
      else extra.push(`${base} > * + * { margin-left: ${colGap}; }`);
    }
  }
  return `${css}\n\n/* ---- gerado para TVs com navegador antigo ---- */\n${extra.join('\n')}\n`;
}

// ---------------- Ícones e abertura ----------------

function images() {
  const py = `
import sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA')
# build/icon.png é o ícone do Mac (logo arredondado com sombra em 1024): recorta o logo.
w, h = im.size
c = int(w * 824 / 1024)
x = (w - c) // 2
logo = im.crop((x, x - int(w * 0.012), x + c, x + c - int(w * 0.012)))
def icon(size, name):
    bg = Image.new('RGBA', (size, size), (9, 9, 9, 255))
    l = logo.resize((size, size), Image.LANCZOS)
    bg.alpha_composite(l)
    bg.convert('RGB').save(out + '/' + name)
icon(80, 'icon.png')
icon(130, 'largeIcon.png')
splash = Image.new('RGB', (1920, 1080), (9, 9, 9))
l = logo.resize((360, 360), Image.LANCZOS)
splash.paste(l, ((1920 - 360) // 2, (1080 - 360) // 2), l)
splash.save(out + '/splash.png')
`;
  execFileSync('python3', ['-c', py, path.join(ROOT, 'build', 'icon.png'), APP], { stdio: 'inherit' });
}

// ---------------- Montagem ----------------

async function main() {
  const noIpk = process.argv.includes('--no-ipk');
  rm(OUT);
  mkdir(path.join(APP, 'js'));
  mkdir(path.join(APP, 'css'));
  mkdir(path.join(APP, 'vendor'));

  await esbuild.build({
    entryPoints: [path.join(ROOT, 'webos', 'entry.js')],
    bundle: true,
    format: 'iife',
    target: ['chrome68'],
    outfile: path.join(APP, 'js', 'app.js'),
    define: { __APP_VERSION__: JSON.stringify(VERSION) },
    legalComments: 'none',
    minify: true,
    logLevel: 'warning',
  });

  fs.writeFileSync(path.join(APP, 'css', 'app.css'), legacyCss(fs.readFileSync(path.join(ROOT, 'src', 'css', 'app.css'), 'utf8')));
  for (const f of ['hls.min.js', 'mpegts.js']) fs.copyFileSync(path.join(ROOT, 'src', 'vendor', f), path.join(APP, 'vendor', f));
  fs.mkdirSync(path.join(APP, 'audio'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'src', 'audio', 'intro.m4a'), path.join(APP, 'audio', 'intro.m4a'));

  fs.writeFileSync(path.join(APP, 'index.html'), `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=${VW}, height=${VH}, initial-scale=1">
  <title>Click TV</title>
  <link rel="stylesheet" href="css/app.css">
  <script src="vendor/hls.min.js"></script>
  <script src="vendor/mpegts.js"></script>
</head>
<body>
  <div id="app"></div>
  <script src="js/app.js"></script>
</body>
</html>
`);

  fs.writeFileSync(path.join(APP, 'appinfo.json'), `${JSON.stringify({
    id: APP_ID,
    version: VERSION,
    vendor: 'Click TV',
    type: 'web',
    main: 'index.html',
    title: 'Click TV',
    icon: 'icon.png',
    largeIcon: 'largeIcon.png',
    splashBackground: 'splash.png',
    bgColor: '#090909',
    iconColor: '#090909',
    resolution: `${VW}x${VH}`,
    disableBackHistoryAPI: true,
    handlesRelaunch: false,
    requiredPermissions: ['time.query', 'activity.operation'],
  }, null, 2)}\n`);

  images();
  console.log(`App montado em ${APP}`);
  if (noIpk) return;

  const outDir = path.join(ROOT, 'entrega');
  mkdir(outDir);
  const bin = path.join(ROOT, 'node_modules', '.bin', 'ares-package');
  execFileSync(bin, [APP, SERVICE, '-o', OUT], { stdio: 'inherit' });
  const ipk = fs.readdirSync(OUT).find((f) => f.endsWith('.ipk'));
  const dest = path.join(outDir, `ClickTV-${VERSION}-LG-webOS.ipk`);
  fs.copyFileSync(path.join(OUT, ipk), dest);
  console.log(`Pacote: ${dest}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
