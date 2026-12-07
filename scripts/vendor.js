// Copia as bibliotecas de vídeo para src/vendor (o app empacotado não leva node_modules).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'src', 'vendor');
fs.mkdirSync(out, { recursive: true });
for (const [from, to] of [
  ['node_modules/hls.js/dist/hls.min.js', 'hls.min.js'],
  ['node_modules/mpegts.js/dist/mpegts.js', 'mpegts.js'],
]) {
  fs.copyFileSync(path.join(root, from), path.join(out, to));
  console.log('vendor:', to);
}
