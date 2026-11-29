const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hawkDesktop', {
  isDesktop: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  getBackendStatus: () => ipcRenderer.invoke('hawk:backend-status'),
  retryStartup: () => ipcRenderer.invoke('hawk:retry-startup'),
  openEnvFolder: () => ipcRenderer.invoke('hawk:open-env-folder'),
  continueWithoutLocalBackend: () => ipcRenderer.invoke('hawk:continue-ui'),
  notify: (title, body) => ipcRenderer.invoke('hawk:notify', { title, body }),
  setTheme: (theme) => ipcRenderer.send('hawk:theme', theme),
  onBootState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('hawk:boot-state', handler);
    return () => ipcRenderer.removeListener('hawk:boot-state', handler);
  },
});

window.addEventListener('DOMContentLoaded', () => {
  try {
    if (window.location.protocol === 'app:' || window.location.protocol.startsWith('http')) {
      const storedTheme = window.localStorage.getItem('hawk_theme');
      ipcRenderer.send('hawk:theme', storedTheme === 'light' ? 'light' : 'dark');
    }
  } catch {
    // localStorage indisponível na tela temporária de splash
  }
});

window.addEventListener('hawk:theme', (event) => {
  const theme = event?.detail;
  if (theme === 'light' || theme === 'dark') {
    ipcRenderer.send('hawk:theme', theme);
  }
});
