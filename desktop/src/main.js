const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  nativeTheme,
  protocol,
  session,
  shell,
  Tray,
} = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { BackendRunner, checkUrlReachable, sleep } = require('./backend-runner');

const APP_ORIGIN = 'app://hawk';
const DEV_WEB_URL = process.env.HAWK_WEB_URL || 'http://localhost:3000';
const isDev =
  !app.isPackaged &&
  (process.argv.includes('--dev') || process.env.HAWK_DEV === '1');
const isSmokeTest = process.argv.includes('--smoke-test');
const hasExternalBack =
  process.argv.includes('--external-back') || process.env.HAWK_EXTERNAL_BACK === '1';
const hasExternalWeb =
  process.argv.includes('--external-web') || process.env.HAWK_EXTERNAL_WEB === '1';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

if (process.platform === 'win32') {
  app.setAppUserModelId('com.hawk.desktop');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

const rendererDir = path.resolve(__dirname, '../renderer');
const iconPngPath = path.resolve(__dirname, '../assets/icon.png');
const iconIcoPath = path.resolve(__dirname, '../assets/icon.ico');
const splashPath = path.resolve(__dirname, './splash.html');

const backendRunner = new BackendRunner({ app });

let mainWindow = null;
let tray = null;
let devWebChild = null;
let isQuitting = false;
let isSimulatingOffline = false;
let lastBootState = { status: 'loading', message: 'Inicializando HAWK Desktop...' };

function getWindowIconPath() {
  if (process.platform === 'win32' && fs.existsSync(iconIcoPath)) {
    return iconIcoPath;
  }
  if (fs.existsSync(iconPngPath)) {
    return iconPngPath;
  }
  return undefined;
}

function getActiveUiOrigin() {
  return isDev ? DEV_WEB_URL : APP_ORIGIN;
}

function sendBootState(state) {
  lastBootState = state;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('hawk:boot-state', state);
  }
}

function resolveRendererFile(requestPathname) {
  const safeRoot = path.resolve(rendererDir);
  const cleanRel = decodeURIComponent(requestPathname || '/').replace(/^\/+/, '');

  const candidates =
    cleanRel === ''
      ? [path.join(safeRoot, 'index.html')]
      : [
          path.resolve(safeRoot, cleanRel),
          path.resolve(safeRoot, `${cleanRel}.html`),
          path.resolve(safeRoot, cleanRel, 'index.html'),
        ];

  for (const candidate of candidates) {
    if (!candidate.startsWith(safeRoot + path.sep) && candidate !== safeRoot) {
      continue;
    }
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        return { filePath: candidate, status: 200 };
      }
    } catch {
      // Continua para o próximo candidato
    }
  }

  const notFoundPage = path.join(safeRoot, '404.html');
  if (fs.existsSync(notFoundPage)) {
    return { filePath: notFoundPage, status: 404 };
  }

  return null;
}

function registerAppProtocol() {
  protocol.handle('app', async (request) => {
    try {
      const parsed = new URL(request.url);
      const match = resolveRendererFile(parsed.pathname);

      if (!match) {
        return new Response('Recurso não encontrado no HAWK Desktop.', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      const ext = path.extname(match.filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const data = await fs.promises.readFile(match.filePath);

      return new Response(data, {
        status: match.status,
        headers: { 'Content-Type': contentType },
      });
    } catch (error) {
      return new Response(`Erro interno ao carregar arquivo: ${error.message}`, {
        status: 500,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  });
}

async function ensureDevWebReady(onStatus) {
  onStatus(`Aguardando servidor Next.js em ${DEV_WEB_URL}...`);

  // Aguarda brevemente caso o concurrently já esteja subindo o Next.js
  for (let i = 0; i < 6; i++) {
    if (await checkUrlReachable(DEV_WEB_URL)) {
      return { ok: true };
    }
    await sleep(400);
  }

  // Se não estiver subindo via concurrently, inicia automaticamente caso ../web exista
  if (!devWebChild && !hasExternalWeb) {
    const webDir = path.resolve(__dirname, '../../web');
    const nextBin = path.join(webDir, 'node_modules', 'next', 'dist', 'bin', 'next');

    if (fs.existsSync(nextBin)) {
      onStatus('Iniciando interface Next.js em modo desenvolvimento...');
      devWebChild = spawn(process.execPath, [nextBin, 'dev'], {
        cwd: webDir,
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: '1',
        },
        stdio: 'ignore',
        windowsHide: true,
      });

      devWebChild.on('exit', () => {
        devWebChild = null;
      });
    }
  }

  const startedAt = Date.now();
  while (Date.now() - startedAt < 45000) {
    if (await checkUrlReachable(DEV_WEB_URL)) {
      return { ok: true };
    }
    await sleep(500);
  }

  return {
    ok: false,
    message: `Não foi possível conectar ao front-end de desenvolvimento em ${DEV_WEB_URL}. Execute "npm run dev:desktop" na raiz do projeto.`,
  };
}

function stopDevWeb() {
  if (!devWebChild) return;
  const pid = devWebChild.pid;
  devWebChild = null;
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
    // Processo já finalizado
  }
}

function isInternalAppUrl(targetUrl) {
  return (
    targetUrl.startsWith(APP_ORIGIN) ||
    targetUrl.startsWith(DEV_WEB_URL) ||
    targetUrl.startsWith('file://')
  );
}

function navigateAppRoute(routePath) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.focus();
  mainWindow.loadURL(`${getActiveUiOrigin()}${routePath}`);
}

function setOfflineSimulation(enabled) {
  isSimulatingOffline = Boolean(enabled);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setTitle(
      isSimulatingOffline
        ? 'HAWK | Monitoramento e Gestão de Ativos [FALHA DE API SIMULADA]'
        : 'HAWK | Monitoramento e Gestão de Ativos',
    );
  }
  buildAppMenu();
  refreshTrayMenu();

  if (Notification.isSupported()) {
    new Notification({
      title: isSimulatingOffline ? 'Simulação de falha ativada' : 'Conexão com a API restaurada',
      body: isSimulatingOffline
        ? 'As requisições para a API local estão bloqueadas para demonstração. Use "Tentar novamente" após restaurar.'
        : 'A comunicação com a API voltou ao normal. Clique em "Tentar novamente" na tela.',
      icon: getWindowIconPath(),
    }).show();
  }
}

function setupApiFailureInterceptor() {
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://localhost:3001/*', 'http://127.0.0.1:3001/*'] },
    (_details, callback) => {
      callback({ cancel: isSimulatingOffline });
    },
  );
}

function buildAppMenu() {
  const template = [
    {
      label: 'HAWK',
      submenu: [
        {
          label: 'Ir para Dashboard',
          accelerator: 'Alt+1',
          click: () => navigateAppRoute('/dashboard'),
        },
        {
          label: 'Monitoramentos',
          accelerator: 'Alt+2',
          click: () => navigateAppRoute('/monitoramentos'),
        },
        {
          label: 'Alertas',
          accelerator: 'Alt+3',
          click: () => navigateAppRoute('/alertas'),
        },
        {
          label: 'Chamados',
          accelerator: 'Alt+4',
          click: () => navigateAppRoute('/chamados'),
        },
        {
          label: 'Inventário',
          accelerator: 'Alt+5',
          click: () => navigateAppRoute('/inventario'),
        },
        {
          label: 'Relatórios',
          accelerator: 'Alt+6',
          click: () => navigateAppRoute('/relatorios'),
        },
        {
          label: 'Configurações',
          accelerator: 'Alt+7',
          click: () => navigateAppRoute('/configuracoes'),
        },
        { type: 'separator' },
        {
          label: isSimulatingOffline
            ? 'Restaurar comunicação com a API'
            : 'Simular falha de comunicação com a API',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => setOfflineSimulation(!isSimulatingOffline),
        },
        {
          label: 'Minimizar para a bandeja',
          accelerator: 'CmdOrCtrl+M',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed() && tray) {
              mainWindow.hide();
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Sair',
          accelerator: 'Alt+F4',
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ],
    },
    {
      label: 'Exibir',
      submenu: [
        { label: 'Recarregar', role: 'reload' },
        { label: 'Forçar Recarregamento', role: 'forceReload' },
        { type: 'separator' },
        { label: 'Aumentar Zoom', role: 'zoomIn' },
        { label: 'Diminuir Zoom', role: 'zoomOut' },
        { label: 'Zoom Padrão', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Tela Cheia', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Ferramentas do Desenvolvedor', role: 'toggleDevTools' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function refreshTrayMenu() {
  if (!tray) return;
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Abrir HAWK',
      click: () => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.show();
        mainWindow.focus();
      },
    },
    { type: 'separator' },
    { label: 'Dashboard', click: () => navigateAppRoute('/dashboard') },
    { label: 'Monitoramentos', click: () => navigateAppRoute('/monitoramentos') },
    { label: 'Alertas', click: () => navigateAppRoute('/alertas') },
    { label: 'Chamados', click: () => navigateAppRoute('/chamados') },
    { label: 'Inventário', click: () => navigateAppRoute('/inventario') },
    { type: 'separator' },
    {
      label: isSimulatingOffline
        ? 'Restaurar comunicação com a API'
        : 'Simular falha de comunicação com a API',
      click: () => setOfflineSimulation(!isSimulatingOffline),
    },
    {
      label: 'Reiniciar API Local',
      click: () => {
        setOfflineSimulation(false);
        bootApplication();
      },
    },
    { type: 'separator' },
    {
      label: 'Sair do HAWK',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function setupTray() {
  const trayIconSource = getWindowIconPath();
  if (!trayIconSource) return;

  const image = nativeImage.createFromPath(trayIconSource);
  if (image.isEmpty()) return;

  tray = new Tray(image.resize({ width: 16, height: 16 }));
  tray.setToolTip('HAWK — Monitoramento e Gestão de Ativos');
  refreshTrayMenu();

  tray.on('double-click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

async function openMainInterface() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (isDev) {
    const devWeb = await ensureDevWebReady((message) =>
      sendBootState({ status: 'loading', message }),
    );
    if (!devWeb.ok) {
      sendBootState({
        status: 'error',
        message: devWeb.message,
        canContinue: false,
      });
      return;
    }
    await mainWindow.loadURL(`${DEV_WEB_URL}/dashboard`);
    return;
  }

  const indexHtml = path.join(rendererDir, 'index.html');
  if (!fs.existsSync(indexHtml)) {
    sendBootState({
      status: 'error',
      message:
        'Os arquivos estáticos da interface ainda não foram gerados em desktop/renderer. ' +
        'Execute "npm run build:desktop" na raiz (ou use "npm run dev:desktop" em desenvolvimento).',
      canContinue: false,
    });
    return;
  }

  await mainWindow.loadURL(`${APP_ORIGIN}/dashboard`);
}

async function waitExternalBackend(onStatus) {
  onStatus(`Aguardando API iniciar em ${backendRunner.apiUrl}...`);
  const startedAt = Date.now();
  while (Date.now() - startedAt < 25000) {
    if (await backendRunner.isReachable()) {
      backendRunner.external = true;
      return { ok: true, external: true };
    }
    await sleep(450);
  }
  // Caso o processo externo não tenha subido (ex: falta back/.env), roda o diagnóstico padrão
  return backendRunner.ensureRunning({ isDev, onStatus });
}

async function bootApplication() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  await mainWindow.loadFile(splashPath);
  sendBootState({ status: 'loading', message: 'Iniciando serviços locais do HAWK...' });

  const backendResult = hasExternalBack
    ? await waitExternalBackend((message) => sendBootState({ status: 'loading', message }))
    : await backendRunner.ensureRunning({
        isDev,
        onStatus: (message) => sendBootState({ status: 'loading', message }),
      });

  if (!backendResult.ok) {
    sendBootState({
      status: 'error',
      message: backendResult.message,
      logs: backendResult.logs,
      envPaths: backendResult.envPaths,
      canContinue: true,
    });
    return;
  }

  await openMainInterface();
}

async function runSmokeTest() {
  try {
    await mainWindow.loadFile(splashPath);
    const backendResult = await backendRunner.ensureRunning({
      isDev: false,
      onStatus: (msg) => console.log('[HAWK Smoke Boot]', msg),
    });
    await mainWindow.loadURL(`${APP_ORIGIN}/login`);
    await sleep(800);
    const info = await mainWindow.webContents.executeJavaScript(`({
      origin: window.location.origin,
      pathname: window.location.pathname,
      title: document.title,
      hasBridge: Boolean(window.hawkDesktop && window.hawkDesktop.isDesktop),
      bodyLength: document.body ? document.body.innerText.length : 0
    })`);
    console.log('[HAWK Smoke Test]', JSON.stringify({ ...info, backendOk: backendResult.ok }));
    if (
      !backendResult.ok ||
      info.origin !== APP_ORIGIN ||
      !info.hasBridge ||
      !info.title.includes('HAWK')
    ) {
      if (!backendResult.ok) {
        console.error('[HAWK Smoke Backend Error]', backendResult.message, backendResult.logs);
      }
      cleanupProcesses();
      app.exit(1);
      return;
    }
    isQuitting = true;
    app.quit();
  } catch (err) {
    console.error('[HAWK Smoke Test Error]', err);
    cleanupProcesses();
    app.exit(1);
  }
}

function createMainWindow() {
  nativeTheme.themeSource = 'dark';

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1080,
    minHeight: 680,
    title: 'HAWK | Monitoramento e Gestão de Ativos',
    backgroundColor: '#0d1117',
    icon: getWindowIconPath(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (!isSmokeTest) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (mainWindow.webContents.getURL().startsWith('file://')) {
      mainWindow.webContents.send('hawk:boot-state', lastBootState);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isInternalAppUrl(url)) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isInternalAppUrl(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  if (isSmokeTest) {
    runSmokeTest();
  } else {
    bootApplication();
  }
}

function registerIpcHandlers() {
  ipcMain.handle('hawk:backend-status', () => backendRunner.getStatus());

  ipcMain.handle('hawk:retry-startup', async () => {
    await bootApplication();
    return backendRunner.getStatus();
  });

  ipcMain.handle('hawk:continue-ui', async () => {
    await openMainInterface();
    return { ok: true };
  });

  ipcMain.handle('hawk:open-env-folder', async () => {
    const rootDir = backendRunner.resolveRootDir();
    const targetDir =
      !app.isPackaged && fs.existsSync(rootDir)
        ? rootDir
        : app.getPath('userData');
    await shell.openPath(targetDir);
    return { path: targetDir };
  });

  ipcMain.handle('hawk:notify', (_event, payload) => {
    if (!Notification.isSupported()) return { ok: false };
    const notification = new Notification({
      title: payload?.title || 'HAWK',
      body: payload?.body || '',
      icon: getWindowIconPath(),
    });
    notification.show();
    return { ok: true };
  });

  ipcMain.on('hawk:theme', (_event, theme) => {
    if (theme === 'light' || theme === 'dark') {
      nativeTheme.themeSource = theme;
    }
  });
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    registerAppProtocol();
    setupApiFailureInterceptor();
    registerIpcHandlers();
    buildAppMenu();
    setupTray();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });
}

function cleanupProcesses() {
  backendRunner.stop();
  stopDevWeb();
}

app.on('before-quit', () => {
  isQuitting = true;
  cleanupProcesses();
});

app.on('will-quit', () => {
  cleanupProcesses();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isQuitting) {
    cleanupProcesses();
    app.quit();
  }
});
