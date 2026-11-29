const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, 'utf8');
  const vars = {};

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    vars[key] = value;
  }

  return vars;
}

function checkUrlReachable(targetUrl, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (!settled) {
        settled = true;
        resolve(ok);
      }
    };

    try {
      const parsed = new URL(targetUrl);
      const client = parsed.protocol === 'https:' ? https : http;
      const req = client.request(
        parsed,
        { method: 'GET', timeout: timeoutMs },
        (res) => {
          res.resume();
          // Qualquer resposta HTTP < 500 (incluindo 200 ou 401 do AuthGuard) confirma que o servidor subiu
          finish((res.statusCode ?? 500) < 500);
        },
      );

      req.on('timeout', () => {
        req.destroy();
        finish(false);
      });
      req.on('error', () => finish(false));
      req.end();
    } catch {
      finish(false);
    }
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class BackendRunner {
  constructor({ app }) {
    this.app = app;
    this.apiUrl = process.env.HAWK_API_URL || 'http://localhost:3001';
    this.child = null;
    this.external = false;
    this.logs = [];
    this.lastError = null;
  }

  get apiPort() {
    try {
      const parsed = new URL(this.apiUrl);
      return parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
    } catch {
      return '3001';
    }
  }

  resolveBackendDir() {
    if (this.app.isPackaged) {
      return path.join(process.resourcesPath, 'back');
    }
    return path.resolve(__dirname, '../../back');
  }

  resolveRootDir() {
    if (this.app.isPackaged) {
      return process.resourcesPath;
    }
    return path.resolve(__dirname, '../..');
  }

  getEnvCandidatePaths() {
    const rootDir = this.resolveRootDir();
    const backendDir = this.resolveBackendDir();
    const rootEnv = path.join(rootDir, '.env');
    const backendEnv = path.join(backendDir, '.env');
    const userDataEnv = path.join(this.app.getPath('userData'), '.env');

    if (this.app.isPackaged) {
      const exeDirEnv = path.join(path.dirname(this.app.getPath('exe')), '.env');
      return [rootEnv, backendEnv, exeDirEnv, userDataEnv];
    }

    return [rootEnv, backendEnv, userDataEnv];
  }

  appendLog(source, chunk) {
    const text = chunk.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trimEnd();
      if (!trimmed) continue;
      this.logs.push(`[${source}] ${trimmed}`);
      if (this.logs.length > 80) {
        this.logs.shift();
      }
    }
  }

  async isReachable() {
    return checkUrlReachable(this.apiUrl);
  }

  getStatus() {
    return {
      apiUrl: this.apiUrl,
      running: Boolean(this.external || (this.child && this.child.exitCode === null)),
      external: this.external,
      lastError: this.lastError,
      logs: [...this.logs],
      envPaths: this.getEnvCandidatePaths(),
    };
  }

  resolveEntryScript(backendDir, isDev) {
    const distMain = path.join(backendDir, 'dist', 'main.js');
    const distSrcMain = path.join(backendDir, 'dist', 'src', 'main.js');

    if (fs.existsSync(distMain)) return { script: distMain, mode: 'prod' };
    if (fs.existsSync(distSrcMain)) return { script: distSrcMain, mode: 'prod' };

    if (!this.app.isPackaged) {
      const nestBin = path.join(backendDir, 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js');
      if (fs.existsSync(nestBin)) {
        return {
          script: nestBin,
          args: isDev ? ['start', '--watch'] : ['start'],
          mode: 'nest-cli',
        };
      }
    }

    return null;
  }

  async ensureRunning({ isDev = false, onStatus = () => {} } = {}) {
    this.lastError = null;
    onStatus('Verificando conexão com a API do HAWK...');

    if (await this.isReachable()) {
      this.external = true;
      onStatus(`Conectado à API em ${this.apiUrl}`);
      return { ok: true, external: true };
    }

    this.external = false;
    const backendDir = this.resolveBackendDir();
    const envPaths = this.getEnvCandidatePaths();

    if (!fs.existsSync(backendDir)) {
      this.lastError = `Diretório do backend não encontrado em: ${backendDir}`;
      return {
        ok: false,
        reason: 'missing_backend',
        message: this.lastError,
        logs: [...this.logs],
        envPaths,
      };
    }

    const mergedFileEnv = envPaths.reduce(
      (acc, envPath) => ({ ...acc, ...parseEnvFile(envPath) }),
      {},
    );

    const effectiveDatabaseUrl = mergedFileEnv.DATABASE_URL || process.env.DATABASE_URL;
    const effectiveJwtSecret = mergedFileEnv.JWT_SECRET || process.env.JWT_SECRET;

    if (!effectiveDatabaseUrl || !effectiveJwtSecret) {
      const missingKeys = [
        !effectiveDatabaseUrl ? 'DATABASE_URL' : null,
        !effectiveJwtSecret ? 'JWT_SECRET' : null,
      ].filter(Boolean);

      this.lastError =
        `Configuração de ambiente ausente (${missingKeys.join(', ')}). ` +
        `Verifique o arquivo .env na raiz do projeto antes de iniciar a API local.`;

      return {
        ok: false,
        reason: 'missing_env',
        message: this.lastError,
        logs: [...this.logs],
        envPaths,
      };
    }

    const entry = this.resolveEntryScript(backendDir, isDev);
    if (!entry) {
      this.lastError =
        'Build do backend não encontrado (back/dist/main.js) e dependências do back ainda não instaladas.';
      return {
        ok: false,
        reason: 'missing_build',
        message: this.lastError,
        logs: [...this.logs],
        envPaths,
      };
    }

    this.stop();
    this.logs = [];
    onStatus('Iniciando servidor local do HAWK (NestJS)...');

    const spawnEnv = {
      ...process.env,
      ...mergedFileEnv,
      ELECTRON_RUN_AS_NODE: '1',
      PORT: this.apiPort,
      WEB_URL: process.env.WEB_URL || 'http://localhost:3000',
    };

    const scriptArgs = [entry.script, ...(entry.args || [])];
    const child = spawn(process.execPath, scriptArgs, {
      cwd: backendDir,
      env: spawnEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.child = child;
    let exitInfo = null;

    child.stdout.on('data', (chunk) => this.appendLog('API', chunk));
    child.stderr.on('data', (chunk) => this.appendLog('API:ERR', chunk));
    child.on('error', (err) => {
      this.appendLog('SPAWN', err.message);
      exitInfo = err.message;
    });
    child.on('exit', (code, signal) => {
      exitInfo = `Processo encerrado (código ${code ?? 'null'}, sinal ${signal ?? 'null'})`;
      if (this.child === child) {
        this.child = null;
      }
    });

    const maxWaitMs = isDev ? 45000 : 30000;
    const startedAt = Date.now();

    while (Date.now() - startedAt < maxWaitMs) {
      if (await this.isReachable()) {
        onStatus('Servidor local do HAWK pronto!');
        return { ok: true, external: false };
      }

      if (exitInfo) {
        this.lastError = `A API local encerrou durante a inicialização: ${exitInfo}`;
        return {
          ok: false,
          reason: 'crashed',
          message: this.lastError,
          logs: [...this.logs],
          envPaths,
        };
      }

      await sleep(400);
    }

    this.lastError = `Tempo limite excedido aguardando a API responder em ${this.apiUrl}.`;
    return {
      ok: false,
      reason: 'timeout',
      message: this.lastError,
      logs: [...this.logs],
      envPaths,
    };
  }

  stop() {
    if (!this.child || this.external) return;
    const pid = this.child.pid;
    this.child = null;

    if (!pid) return;
    try {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } else {
        process.kill(pid, 'SIGTERM');
      }
    } catch {
      // Processo já encerrado
    }
  }
}

module.exports = {
  BackendRunner,
  checkUrlReachable,
  sleep,
};
