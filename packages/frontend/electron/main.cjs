/**
 * Electron shell for the GraphiteWeaver editor.
 *
 * The renderer runs with nodeIntegration so the frontend's stdio NDJSON client
 * can spawn `python -m harness.daemon` as a child process (Constitution VII).
 * Loading it via a preload/IPC bridge would add another protocol hop; this is a
 * local-only developer tool.
 */
const { app, BrowserWindow, shell, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');

const repoRoot = path.resolve(__dirname, '..', '..', '..');
const backendPath = path.join(repoRoot, 'packages', 'backend');
const projectRoot = process.env.GRAPHITEWEAVER_PROJECT_ROOT || process.cwd();

process.env.GRAPHITEWEAVER_BACKEND_PATH = backendPath;
process.env.GRAPHITEWEAVER_PROJECT_ROOT = projectRoot;
process.env.PYTHONPATH = `${backendPath}/src`;

try {
  fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
} catch (error) {
  console.error('[Electron] failed to create .graphiteweaver directory:', error);
}

function createWindow() {
  const isDark = nativeTheme.shouldUseDarkColors;
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    backgroundColor: isDark ? '#0b0f14' : '#ffffff',
    title: 'GraphiteWeaver',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
      additionalArguments: [
        `--graphiteweaver-project-root=${projectRoot}`,
        `--graphiteweaver-backend-path=${backendPath}`,
      ],
    },
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    window.loadURL(devUrl);
    window.webContents.openDevTools({ mode: 'detach' });
  } else {
    window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  // Show the window only once the renderer has painted the correct theme so
  // there is no wrong-theme flash (research.md R-001).
  window.webContents.once('ready-to-show', () => {
    window.show();
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
