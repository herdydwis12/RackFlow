import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webAppDir = path.resolve(__dirname, '..');

function runStep(command, args, envExtra = {}) {
  const isWin = process.platform === 'win32';
  const result = isWin
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', [command, ...args].join(' ')], {
        cwd: webAppDir,
        stdio: 'inherit',
        env: { ...process.env, ...envExtra },
      })
    : spawnSync(command, args, {
        cwd: webAppDir,
        stdio: 'inherit',
        env: { ...process.env, ...envExtra },
      });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Command failed (${result.status}): ${command} ${args.join(' ')}`);
  }
}

async function buildForCloudflare() {
  console.log('[cloudflare-build] Working dir:', webAppDir);

  const nodeModulesDir = path.join(webAppDir, 'node_modules');
  const nextBinPath = path.join(
    nodeModulesDir,
    '.bin',
    process.platform === 'win32' ? 'next.cmd' : 'next'
  );

  // Jika Cloudflare build dijalankan dari repo root (/), pastikan dependency web-app terpasang
  if (!fs.existsSync(nextBinPath)) {
    console.log('[cloudflare-build] Installing web-app dependencies...');
    const hasLock = fs.existsSync(path.join(webAppDir, 'package-lock.json'));
    runStep('npm', hasLock ? ['ci'] : ['install']);
  }

  // 1. Compile Tailwind CSS -> src/app/globals.css
  runStep('node', ['scripts/build-css.mjs']);

  // 2. Pindahkan sementara src/app/api agar Next.js static export (output: 'export') bebas konflik;
  //    endpoint /api/sync dilayani langsung oleh Cloudflare Worker (worker.ts).
  const apiDir = path.join(webAppDir, 'src', 'app', 'api');
  const stashDir = path.join(webAppDir, '.cf-api-stash');
  let stashed = false;

  if (fs.existsSync(stashDir)) {
    fs.rmSync(stashDir, { recursive: true, force: true });
  }

  try {
    if (fs.existsSync(apiDir)) {
      fs.renameSync(apiDir, stashDir);
      stashed = true;
    }

    // Bersihkan cache tipe Next.js (.next/types & .next/dev/types) agar tsc bersih saat export
    for (const rel of [
      path.join('.next', 'types'),
      path.join('.next', 'dev', 'types'),
    ]) {
      const target = path.join(webAppDir, rel);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }

    console.log('[cloudflare-build] Running Next.js static export -> web-app/out ...');
    runStep('npx', ['next', 'build'], { CLOUDFLARE_EXPORT: '1' });
  } finally {
    if (stashed && fs.existsSync(stashDir)) {
      fs.renameSync(stashDir, apiDir);
    }
  }

  const indexHtml = path.join(webAppDir, 'out', 'index.html');
  if (!fs.existsSync(indexHtml)) {
    throw new Error('[cloudflare-build] Static export gagal: web-app/out/index.html tidak ditemukan.');
  }

  console.log('[cloudflare-build] OK -> web-app/out/index.html siap di-deploy ke Cloudflare Workers!');
}

buildForCloudflare().catch((err) => {
  console.error('[cloudflare-build] ERROR:', err.message || err);
  process.exit(1);
});
