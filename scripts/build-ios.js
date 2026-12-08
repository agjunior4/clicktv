#!/usr/bin/env node
// Monta a versão iPhone a partir do MESMO código do Mac e da LG (src/).
//   node scripts/build-ios.js          -> dist-ios/www + projeto do Xcode em ios-app/ + entrega/ClickTV-<versão>-iPhone-Xcode.zip
//   node scripts/build-ios.js --web    -> só dist-ios/www (para testar no navegador)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const esbuild = require('esbuild');

const ROOT = path.join(__dirname, '..');
const WWW = path.join(ROOT, 'dist-ios', 'www');
const IOS = path.join(ROOT, 'ios-app');
const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;
const BUILD_NUMBER = VERSION.split('.').reduce((n, x) => n * 100 + Number(x), 0); // 1.5.0 -> 10500

function rm(p) { fs.rmSync(p, { recursive: true, force: true }); }
function mkdir(p) { fs.mkdirSync(p, { recursive: true }); }
const cap = (...args) => execFileSync(path.join(ROOT, 'node_modules', '.bin', 'cap'), args, { cwd: ROOT, stdio: 'inherit' });

async function web() {
  rm(path.join(ROOT, 'dist-ios'));
  mkdir(path.join(WWW, 'js'));
  mkdir(path.join(WWW, 'css'));
  mkdir(path.join(WWW, 'vendor'));
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'ios-src', 'entry.js')],
    bundle: true,
    format: 'iife',
    target: ['safari15'],
    outfile: path.join(WWW, 'js', 'app.js'),
    define: { __APP_VERSION__: JSON.stringify(VERSION) },
    legalComments: 'none',
    minify: true,
    logLevel: 'warning',
  });
  fs.copyFileSync(path.join(ROOT, 'src', 'css', 'app.css'), path.join(WWW, 'css', 'app.css'));
  for (const f of ['hls.min.js', 'mpegts.js']) fs.copyFileSync(path.join(ROOT, 'src', 'vendor', f), path.join(WWW, 'vendor', f));
  fs.mkdirSync(path.join(WWW, 'audio'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'src', 'audio', 'intro.m4a'), path.join(WWW, 'audio', 'intro.m4a'));
  fs.writeFileSync(path.join(WWW, 'index.html'), `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
  <meta name="format-detection" content="telephone=no">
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
  console.log(`Web montado em ${WWW}`);
}

// ---------------- Imagens: ícone (1024, sem transparência) e abertura ----------------
async function images() {
  const { chromium } = require('playwright');
  const util = fs.readFileSync(path.join(ROOT, 'src', 'js', 'util.js'), 'utf8');
  const svg = /export const LOGO_SVG = `([\s\S]*?)`;/.exec(util)[1];
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  // Ícone: fundo verde-limão inteiro (o iPhone arredonda os cantos sozinho).
  await p.setContent(`<body style="margin:0;background:#E5FA00"><div style="width:1024px;height:1024px;transform:scale(1.16);transform-origin:center">${svg}</div></body>`);
  const iconDir = path.join(IOS, 'App', 'App', 'Assets.xcassets', 'AppIcon.appiconset');
  await p.screenshot({ path: path.join(iconDir, 'AppIcon-512@2x.png'), omitBackground: false });
  // Abertura: preto com o logo no centro.
  await p.setViewportSize({ width: 2732, height: 2732 });
  await p.setContent(`<body style="margin:0;background:#090909;display:flex;align-items:center;justify-content:center;width:2732px;height:2732px"><div style="width:520px;height:520px">${svg}</div></body>`);
  const splashDir = path.join(IOS, 'App', 'App', 'Assets.xcassets', 'Splash.imageset');
  for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
    await p.screenshot({ path: path.join(splashDir, f) });
  }
  await b.close();
  // Tira o canal alfa do ícone (a Apple recusa ícone com transparência).
  execFileSync('python3', ['-c', 'import sys\nfrom PIL import Image\nf=sys.argv[1]\nImage.open(f).convert("RGB").save(f)', path.join(iconDir, 'AppIcon-512@2x.png')]);
}

// ---------------- Info.plist e versão ----------------
function plistSet(xml, key, valueXml) {
  const re = new RegExp(`<key>${key}</key>\\s*(<string>[^<]*</string>|<true/>|<false/>|<dict>[\\s\\S]*?</dict>|<array>[\\s\\S]*?</array>)`);
  if (re.test(xml)) return xml.replace(re, `<key>${key}</key>\n\t${valueXml}`);
  return xml.replace(/<dict>/, `<dict>\n\t<key>${key}</key>\n\t${valueXml}`);
}

function patchNative() {
  const plistPath = path.join(IOS, 'App', 'App', 'Info.plist');
  let xml = fs.readFileSync(plistPath, 'utf8');
  // Servidores IPTV quase sempre usam http:// (sem cadeado): precisa liberar.
  xml = plistSet(xml, 'NSAppTransportSecurity', `<dict>
\t\t<key>NSAllowsArbitraryLoads</key>
\t\t<true/>
\t</dict>`); // só esta chave: com ...ForMedia/...InWebContent o iOS ignoraria a liberação geral
  xml = plistSet(xml, 'UIStatusBarStyle', '<string>UIStatusBarStyleLightContent</string>');
  xml = plistSet(xml, 'UIViewControllerBasedStatusBarAppearance', '<false/>');
  xml = plistSet(xml, 'ITSAppUsesNonExemptEncryption', '<false/>');
  xml = plistSet(xml, 'UIRequiredDeviceCapabilities', '<array>\n\t\t<string>arm64</string>\n\t</array>');
  xml = plistSet(xml, 'CFBundleDevelopmentRegion', '<string>pt-BR</string>');
  fs.writeFileSync(plistPath, xml);

  const pbx = path.join(IOS, 'App', 'App.xcodeproj', 'project.pbxproj');
  let p = fs.readFileSync(pbx, 'utf8');
  p = p.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${VERSION};`);
  p = p.replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${BUILD_NUMBER};`);
  p = p.replace(/TARGETED_DEVICE_FAMILY = [^;]+;/g, 'TARGETED_DEVICE_FAMILY = "1,2";');
  fs.writeFileSync(pbx, p);
}

async function main() {
  await web();
  if (process.argv.includes('--web')) return;
  if (!fs.existsSync(IOS)) cap('add', 'ios', '--packagemanager', 'SPM');
  cap('sync', 'ios');
  patchNative();
  await images();

  const out = path.join(ROOT, 'entrega');
  mkdir(out);
  const zip = path.join(out, `ClickTV-${VERSION}-iPhone-Xcode.zip`);
  rm(zip);
  // Projeto completo do Xcode (não precisa de Node no Mac: o site já vai dentro).
  execFileSync('zip', ['-qr', zip, 'ios-app', '-x', '*/xcuserdata/*', '*/DerivedData/*', '*.DS_Store'], { cwd: ROOT, stdio: 'inherit' });
  console.log(`Projeto do Xcode: ${zip}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
