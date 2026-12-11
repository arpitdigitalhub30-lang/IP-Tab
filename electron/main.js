import { app, BrowserWindow, session } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'Teaching Pad',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    fullscreenable: true,
    icon: path.join(__dirname, '../public/pwa-512x512.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Open maximized for an edge-to-edge Interactive Flat Panel teaching experience
  mainWindow.maximize();

  // Load the compiled Vite web application from dist/index.html
  const indexPath = path.join(__dirname, '../dist/index.html');
  mainWindow.loadFile(indexPath);
}

app.whenReady().then(() => {
  // Allow camera, microphone, screen capture, and fullscreen for lecture recording
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      const allowed = new Set([
        'media',
        'mediaKeySystem',
        'display-capture',
        'fullscreen',
        'clipboard-read',
        'clipboard-sanitized-write',
      ]);
      callback(allowed.has(permission));
    }
  );

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
