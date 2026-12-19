import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createActions, runAction } from '@holt/actions';
import { createContext } from '@holt/core';
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  session,
  shell,
} from 'electron';
import { CHANNELS } from '../shared/bridge';
import { ChangeWatcher } from './watcher';
import { loadWindowState, trackWindowState } from './window-state';

const context = createContext({ env: process.env });
const actions = createActions(context);
const devServerUrl = process.env.ELECTRON_RENDERER_URL;

let mainWindow: BrowserWindow | null = null;
let pendingProject = projectFromArgs(process.argv);

/** `holt ui` passes `--project=<id>` when run inside a project. */
function projectFromArgs(argv: readonly string[]): string | null {
  const arg = argv.find((value) => value.startsWith('--project='));
  return arg ? arg.slice('--project='.length) || null : null;
}

/** Only our own page may call the main process. */
function trusted(event: IpcMainInvokeEvent): boolean {
  const url = event.senderFrame?.url ?? '';
  if (devServerUrl) return url.startsWith(devServerUrl);
  return url.startsWith('file://');
}

function createWindow(): BrowserWindow {
  const state = loadWindowState();
  const window = new BrowserWindow({
    ...(state.centered ? {} : { x: state.bounds.x, y: state.bounds.y }),
    width: state.bounds.width,
    height: state.bounds.height,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: 'Holt',
    backgroundColor: '#0d1117',
    autoHideMenuBar: true,
    // Packaged builds take the icon from the executable; in development, use the source PNG.
    ...(app.isPackaged ? {} : { icon: join(__dirname, '../../resources/icon.png') }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  if (state.maximized) window.maximize();
  trackWindowState(window);
  window.once('ready-to-show', () => {
    if (!process.env.HOLT_SMOKE_SCREENSHOT) window.show();
  });

  if (devServerUrl) void window.loadURL(devServerUrl);
  else void window.loadFile(join(__dirname, '../renderer/index.html'));
  return window;
}

function lockDown(): void {
  // No permission (camera, notifications…) except writing to the clipboard.
  const allowed = new Set(['clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(allowed.has(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_contents, permission) =>
    allowed.has(permission),
  );

  app.on('web-contents-created', (_event, contents) => {
    // Links open in the user's browser; the app never opens new windows.
    contents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (url !== contents.getURL()) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

function registerIpc(watcher: ChangeWatcher): void {
  ipcMain.handle(CHANNELS.invoke, (event, name: unknown, input: unknown) => {
    if (!trusted(event))
      return { ok: false, error: { code: 'FORBIDDEN', message: 'Untrusted sender.' } };
    return runAction(actions, name, input, (error) => console.error(error));
  });

  ipcMain.handle(CHANNELS.pickFolder, async (event) => {
    if (!trusted(event) || !mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a project folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(CHANNELS.pickImage, async (event) => {
    if (!trusted(event) || !mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose an image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  ipcMain.handle(CHANNELS.watch, async (event, projectId: unknown) => {
    if (!trusted(event)) return;
    if (typeof projectId !== 'string') {
      watcher.watchProject(null);
      return;
    }
    const project = await context.global.findProject(projectId);
    watcher.watchProject(project?.path ?? null);
  });

  ipcMain.handle(CHANNELS.initialProject, (event) => {
    if (!trusted(event)) return null;
    const id = pendingProject;
    pendingProject = null;
    return id;
  });
}

/** `HOLT_SMOKE_SCREENSHOT=file.png`: render once, save a screenshot, quit. Used by CI. */
function smokeTest(window: BrowserWindow, target: string): void {
  window.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      const image = await window.webContents.capturePage();
      writeFileSync(target, image.toPNG());
      app.quit();
    }, 4000);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    const project = projectFromArgs(argv);
    if (project) mainWindow.webContents.send(CHANNELS.openProject, project);
  });

  void app.whenReady().then(() => {
    lockDown();
    const watcher = new ChangeWatcher((scope) =>
      mainWindow?.webContents.send(CHANNELS.changed, scope),
    );
    watcher.watchGlobal(context.global.home);
    registerIpc(watcher);
    mainWindow = createWindow();
    mainWindow.on('closed', () => {
      mainWindow = null;
    });
    const screenshot = process.env.HOLT_SMOKE_SCREENSHOT;
    if (screenshot) smokeTest(mainWindow, screenshot);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
    });
    app.on('before-quit', () => watcher.close());
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
