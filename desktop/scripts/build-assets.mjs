import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(desktopDir, '..');
const backDir = path.join(rootDir, 'back');
const webDir = path.join(rootDir, 'web');
const webOutDir = path.join(webDir, 'out');
const rendererDir = path.join(desktopDir, 'renderer');

const args = new Set(process.argv.slice(2));
const webOnly = args.has('--web-only');
const backOnly = args.has('--back-only');

function runStep(label, command, commandArgs, cwd, extraEnv = {}) {
  console.log(`\n[HAWK Desktop] ${label}...`);
  const isWin = process.platform === 'win32';
  const result = spawnSync(isWin ? 'cmd.exe' : command, isWin ? ['/d', '/s', '/c', `${command} ${commandArgs.join(' ')}`] : commandArgs, {
    cwd,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...extraEnv,
    },
  });

  if (result.status !== 0) {
    console.error(`\n[HAWK Desktop] Falha na etapa: ${label}`);
    process.exit(result.status ?? 1);
  }
}

if (!webOnly) {
  runStep('Gerando Prisma Client do back', 'npx', ['prisma', 'generate'], backDir);
  runStep('Compilando API NestJS (back)', 'npm', ['run', 'build'], backDir);
}

if (!backOnly) {
  fs.rmSync(webOutDir, { recursive: true, force: true });
  runStep('Gerando export estático do Next.js (web)', 'npx', ['next', 'build', '--webpack'], webDir, {
    NEXT_OUTPUT_MODE: 'export',
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001',
  });

  if (!fs.existsSync(webOutDir)) {
    console.error('[HAWK Desktop] Pasta web/out não foi gerada pelo Next.js.');
    process.exit(1);
  }

  console.log('\n[HAWK Desktop] Copiando interface exportada para desktop/renderer...');
  fs.rmSync(rendererDir, { recursive: true, force: true });
  fs.cpSync(webOutDir, rendererDir, { recursive: true });
  console.log('[HAWK Desktop] Interface copiada com sucesso para desktop/renderer.');
}

console.log('\n[HAWK Desktop] Build concluído com sucesso!');
