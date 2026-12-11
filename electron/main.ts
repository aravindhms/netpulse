import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { app, BrowserWindow, clipboard, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { autoUpdater } from 'electron-updater';
import {
  checkDnsLeak,
  discoverPathMtu,
  dnsLookup,
  getNetworkSummary,
  pingSingle,
  startIpScan,
  startSpeedtest,
  startTraceroute,
  stopIpScan,
  stopSpeedtest,
  stopTraceroute,
} from './services/networkService';
import {
  getInterfacesAndConnections,
  inspectSslAndWhois,
  sendWakeOnLan,
  startEchoListener,
  startPortScan,
  stopEchoListener,
  stopPortScan,
} from './services/extraToolsService';
import { probeHttpEndpoint, scanWifiNetworks } from './services/httpWifiService';
import {
  addWatchTarget,
  clearOutageHistory,
  configureScheduledSpeedtest,
  generateHealthReport,
  getMonitorSnapshot,
  initMonitorService,
  recordSpeedHistory,
  removeWatchTarget,
  runWatchlistNow,
} from './services/monitorService';
import type {
  AppSettings,
  DnsRecordType,
  HttpProbeRequest,
  ScheduledSpeedLogEntry,
  SpeedtestProfile,
  UpdateStatusEvent,
} from '../src/types/network';

interface PersistedState {
  bounds: { x?: number; y?: number; width: number; height: number; isMaximized?: boolean };
  settings: AppSettings;
}

const DEFAULT_STATE: PersistedState = {
  bounds: { width: 1320, height: 840, isMaximized: false },
  settings: {
    theme: 'dark',
    minimizeToTray: true,
    lastTool: 'ip-scanner',
    scheduledSpeedMinutes: 0,
  },
};

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let stateFilePath = '';
let appState: PersistedState = structuredClone(DEFAULT_STATE);

function loadState() {
  stateFilePath = path.join(app.getPath('userData'), 'netpulse-state.json');
  try {
    if (fs.existsSync(stateFilePath)) {
      const parsed = JSON.parse(fs.readFileSync(stateFilePath, 'utf8')) as Partial<PersistedState>;
      const loadedTool = parsed.settings?.lastTool;
      const safeTool =
        loadedTool && (loadedTool as string) !== 'realtime-graph'
          ? loadedTool
          : DEFAULT_STATE.settings.lastTool;
      appState = {
        bounds: { ...DEFAULT_STATE.bounds, ...(parsed.bounds ?? {}) },
        settings: {
          ...DEFAULT_STATE.settings,
          ...(parsed.settings ?? {}),
          lastTool: safeTool,
        },
      };
    }
  } catch {
    appState = structuredClone(DEFAULT_STATE);
  }
}

function saveState() {
  if (!stateFilePath) return;
  try {
    fs.writeFileSync(stateFilePath, JSON.stringify(appState, null, 2));
  } catch {
    // ignore state save errors
  }
}

function createTrayPng(dotColor: [number, number, number]): Buffer {
  const size = 16;
  const rgba = Buffer.alloc(size * size * 4);
  const setPx = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const i = (y * size + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = a;
  };

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const border = x === 1 || x === size - 2 || y === 1 || y === size - 2;
      if (border) setPx(x, y, 34, 211, 238, 200);
      else setPx(x, y, 10, 14, 20, 255);
    }
  }

  const wave: Array<[number, number]> = [
    [3, 8], [4, 8], [5, 5], [6, 11], [7, 12], [8, 4], [9, 6], [10, 8], [11, 8],
  ];
  for (const [x, y] of wave) setPx(x, y, 34, 211, 238, 255);

  for (let y = 10; y <= 14; y++) {
    for (let x = 10; x <= 14; x++) {
      if ((x - 12) ** 2 + (y - 12) ** 2 <= 4.5) {
        setPx(x, y, dotColor[0], dotColor[1], dotColor[2], 255);
      }
    }
  }

  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }

  const crc32 = (buf: Buffer) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function getAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../build/icon.png'),
    path.join(process.cwd(), 'build/icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function setupTray() {
  const healthyImg = nativeImage.createFromBuffer(createTrayPng([16, 185, 129]));
  const warnImg = nativeImage.createFromBuffer(createTrayPng([245, 158, 11]));
  const downImg = nativeImage.createFromBuffer(createTrayPng([244, 63, 94]));

  tray = new Tray(healthyImg);
  tray.setToolTip('NetPulse — Checking connectivity...');

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Open NetPulse', click: () => showMainWindow() },
    {
      label: 'Run Speedtest',
      click: () => {
        showMainWindow();
        mainWindow?.webContents.send('app:navigate-tool', 'speedtest');
        mainWindow?.webContents.send('app:trigger-speedtest');
      },
    },
    {
      label: 'Copy Public IP',
      click: async () => {
        const sum = await getNetworkSummary();
        if (sum.publicIp) clipboard.writeText(sum.publicIp);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit NetPulse',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => showMainWindow());

  const updateHealth = async () => {
    if (!tray || tray.isDestroyed()) return;
    const probe = await pingSingle('1.1.1.1', 900);
    mainWindow?.webContents.send('app:live-health-ping', probe.alive ? probe.latencyMs : null);
    if (!probe.alive || probe.latencyMs === null) {
      tray.setImage(downImg);
      tray.setToolTip('NetPulse — Offline / High Loss');
    } else if (probe.latencyMs > 90) {
      tray.setImage(warnImg);
      tray.setToolTip(`NetPulse — Degraded (${probe.latencyMs} ms)`);
    } else {
      tray.setImage(healthyImg);
      tray.setToolTip(`NetPulse — Online (${probe.latencyMs} ms)`);
    }
  };

  updateHealth();
  setInterval(updateHealth, 10000);
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  const sendStatus = (ev: UpdateStatusEvent) => {
    mainWindow?.webContents.send('app:update-status', ev);
  };

  autoUpdater.on('checking-for-update', () => sendStatus({ status: 'checking' }));
  autoUpdater.on('update-available', (info) =>
    sendStatus({ status: 'available', version: info.version })
  );
  autoUpdater.on('update-not-available', () => sendStatus({ status: 'not-available' }));
  autoUpdater.on('download-progress', () => sendStatus({ status: 'downloading' }));
  autoUpdater.on('update-downloaded', (info) =>
    sendStatus({ status: 'downloaded', version: info.version })
  );
  autoUpdater.on('error', (err) =>
    sendStatus({ status: 'error', message: err.message })
  );

  if (app.isPackaged) {
    setTimeout(() => {
      autoUpdater.checkForUpdatesAndNotify().catch(() => {});
    }, 6000);
  }
}

function createWindow() {
  const iconPath = getAppIconPath();
  mainWindow = new BrowserWindow({
    width: appState.bounds.width,
    height: appState.bounds.height,
    x: appState.bounds.x,
    y: appState.bounds.y,
    minWidth: 1020,
    minHeight: 680,
    frame: false,
    backgroundColor: appState.settings.theme === 'light' ? '#F3F5F8' : '#07090D',
    icon: iconPath,
    title: 'NetPulse',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (appState.bounds.isMaximized) mainWindow.maximize();

  const persistBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isMax = mainWindow.isMaximized();
    appState.bounds.isMaximized = isMax;
    if (!isMax) {
      const b = mainWindow.getBounds();
      appState.bounds.x = b.x;
      appState.bounds.y = b.y;
      appState.bounds.width = b.width;
      appState.bounds.height = b.height;
    }
    saveState();
  };

  mainWindow.on('resize', persistBounds);
  mainWindow.on('move', persistBounds);

  mainWindow.on('close', (e) => {
    if (!isQuitting && appState.settings.minimizeToTray) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.netpulse.telemetry');
  loadState();

  initMonitorService(app.getPath('userData'), (snap) => {
    mainWindow?.webContents.send('monitor:updated', snap);
  });
  configureScheduledSpeedtest(appState.settings.scheduledSpeedMinutes);

  ipcMain.handle('window:control', (_, action: 'minimize' | 'maximize' | 'close') => {
    if (!mainWindow) return;
    if (action === 'minimize') {
      if (appState.settings.minimizeToTray) mainWindow.hide();
      else mainWindow.minimize();
    } else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') {
      if (appState.settings.minimizeToTray) mainWindow.hide();
      else {
        isQuitting = true;
        mainWindow.close();
      }
    }
  });

  ipcMain.handle('app:open-external', (_, rawUrl: string) => {
    if (/^https?:\/\//i.test(rawUrl)) {
      return shell.openExternal(rawUrl);
    }
    return Promise.resolve();
  });

  ipcMain.handle('app:get-settings', () => appState.settings);
  ipcMain.handle('app:update-settings', (_, patch: Partial<AppSettings>) => {
    appState.settings = { ...appState.settings, ...patch };
    if (patch.scheduledSpeedMinutes !== undefined) {
      configureScheduledSpeedtest(patch.scheduledSpeedMinutes);
    }
    saveState();
    return appState.settings;
  });

  ipcMain.handle('app:check-updates', async (): Promise<UpdateStatusEvent> => {
    if (!app.isPackaged) {
      return { status: 'not-available', message: 'Dev build (auto-update active in packaged app)' };
    }
    try {
      const res = await autoUpdater.checkForUpdates();
      if (res?.updateInfo?.version && res.updateInfo.version !== app.getVersion()) {
        return { status: 'available', version: res.updateInfo.version };
      }
      return { status: 'not-available' };
    } catch (err) {
      return { status: 'error', message: err instanceof Error ? err.message : 'Update check failed' };
    }
  });

  ipcMain.handle('app:install-update', () => {
    isQuitting = true;
    autoUpdater.quitAndInstall();
  });

  ipcMain.handle('net:summary', () => getNetworkSummary());

  ipcMain.handle('net:ip-scan:start', (_, cidr: string) =>
    startIpScan(cidr, (ev) => {
      mainWindow?.webContents.send('net:ip-scan:progress', ev);
    })
  );
  ipcMain.handle('net:ip-scan:stop', (_, scanId: string) => {
    stopIpScan(scanId);
  });
  ipcMain.handle('net:wol', (_, mac: string) => sendWakeOnLan(mac));

  ipcMain.handle('net:speedtest:start', (_, profile: SpeedtestProfile) =>
    startSpeedtest(profile, (ev) => {
      mainWindow?.webContents.send('net:speedtest:progress', ev);
      if (
        ev.stage === 'complete' &&
        ev.downloadMbps !== null &&
        ev.uploadMbps !== null &&
        ev.pingMs !== null
      ) {
        recordSpeedHistory({
          timestamp: Date.now(),
          source: 'manual',
          downloadMbps: ev.downloadMbps,
          uploadMbps: ev.uploadMbps,
          pingMs: ev.pingMs,
          bufferbloatGrade: ev.bufferbloatGrade,
        });
      }
    })
  );
  ipcMain.handle('net:speedtest:stop', (_, testId: string) => {
    stopSpeedtest(testId);
  });

  ipcMain.handle('monitor:snapshot', () => getMonitorSnapshot());
  ipcMain.handle(
    'monitor:add-watch',
    (_, input: { label: string; host: string; kind: 'lan' | 'wan' | 'ssl' }) =>
      addWatchTarget(input)
  );
  ipcMain.handle('monitor:remove-watch', (_, id: string) => removeWatchTarget(id));
  ipcMain.handle('monitor:run-now', () => runWatchlistNow());
  ipcMain.handle('monitor:record-speed', (_, entry: Omit<ScheduledSpeedLogEntry, 'id'>) =>
    recordSpeedHistory(entry)
  );
  ipcMain.handle('monitor:clear-outages', () => clearOutageHistory());

  ipcMain.handle('net:port-scan:start', (_, target: string, portsSpec: string) =>
    startPortScan(target, portsSpec, (ev) => {
      mainWindow?.webContents.send('net:port-scan:progress', ev);
    })
  );
  ipcMain.handle('net:port-scan:stop', (_, scanId: string) => {
    stopPortScan(scanId);
  });

  ipcMain.handle('net:echo:start', (_, port: number, mode: 'http' | 'tcp') =>
    startEchoListener(port, mode, (status) => {
      mainWindow?.webContents.send('net:echo:status', status);
    })
  );
  ipcMain.handle('net:echo:stop', () => stopEchoListener());

  ipcMain.handle(
    'net:dns-lookup',
    (_, domain: string, recordType: DnsRecordType, resolver: string) =>
      dnsLookup(domain, recordType, resolver)
  );
  ipcMain.handle('net:dns-leak', () => checkDnsLeak());

  ipcMain.handle(
    'net:traceroute:start',
    (_, target: string, options: { resolveHostnames: boolean; maxHops: number }) =>
      startTraceroute(target, options, (ev) => {
        mainWindow?.webContents.send('net:traceroute:event', ev);
      })
  );
  ipcMain.handle('net:traceroute:stop', (_, traceId: string) => {
    stopTraceroute(traceId);
  });
  ipcMain.handle('net:path-mtu', (_, target: string) => discoverPathMtu(target));

  ipcMain.handle('net:ssl-whois', (_, target: string) => inspectSslAndWhois(target));
  ipcMain.handle('net:interfaces-connections', () => getInterfacesAndConnections());
  ipcMain.handle('net:http-probe', (_, req: HttpProbeRequest) => probeHttpEndpoint(req));
  ipcMain.handle('net:wifi-scan', () => scanWifiNetworks());
  ipcMain.handle('net:health-report', () => generateHealthReport());

  setupTray();
  setupAutoUpdater();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else showMainWindow();
  });
});

app.on('before-quit', async () => {
  isQuitting = true;
  await stopEchoListener().catch(() => {});
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !appState.settings.minimizeToTray) {
    app.quit();
  }
});
