#!/usr/bin/env node
// Baixa o FFmpeg do Mac (Apple Silicon e Intel) do npm para vendor/ffmpeg/darwin-<arch>/ffmpeg.
// Ele vai dentro do app e converte na hora formatos que o Chromium não toca (AC3, DTS, MKV...).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PKGS = {
  'darwin-arm64': '@ffmpeg-installer/darwin-arm64@4.1.5',
  'darwin-x64': '@ffmpeg-installer/darwin-x64@4.1.0',
};

for (const [dir, spec] of Object.entries(PKGS)) {
  const outDir = path.join(ROOT, 'vendor', 'ffmpeg', dir);
  const out = path.join(outDir, 'ffmpeg');
  if (fs.existsSync(out) && fs.statSync(out).size > 1e6) { console.log(`FFmpeg ${dir}: já existe`); continue; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clicktv-ffmpeg-'));
  try {
    const tgz = execFileSync('npm', ['pack', spec, '--silent'], { cwd: tmp, encoding: 'utf8' }).trim().split('\n').pop();
    execFileSync('tar', ['xzf', path.join(tmp, tgz), '-C', tmp]);
    fs.mkdirSync(outDir, { recursive: true });
    fs.copyFileSync(path.join(tmp, 'package', 'ffmpeg'), out);
    fs.chmodSync(out, 0o755);
    console.log(`FFmpeg ${dir}: ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
