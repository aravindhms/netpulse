import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  DnsRecordType,
  EchoListenerStatus,
  HttpProbeRequest,
  MonitorSnapshot,
  NetPulseAPI,
  PortScanProgressEvent,
  ScanProgressEvent,
  ScheduledSpeedLogEntry,
  SpeedtestProfile,
  SpeedtestProgressEvent,
  ToolId,
  TracerouteEvent,
  UpdateStatusEvent,
} from '../src/types/network';

const api: NetPulseAPI = {
  windowControl: (action) => ipcRenderer.invoke('window:control', action),
  openExternalUrl: (url: string) => ipcRenderer.invoke('app:open-external', url),
  getSettings: () => ipcRenderer.invoke('app:get-settings'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('app:update-settings', patch),
  onNavigateTool: (cb: (tool: ToolId) => void) => {
    const handler = (_: unknown, tool: ToolId) => cb(tool);
    ipcRenderer.on('app:navigate-tool', handler);
    return () => ipcRenderer.removeListener('app:navigate-tool', handler);
  },
  onTriggerSpeedtest: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('app:trigger-speedtest', handler);
    return () => ipcRenderer.removeListener('app:trigger-speedtest', handler);
  },
  onLiveHealthPing: (cb: (ms: number | null) => void) => {
    const handler = (_: unknown, ms: number | null) => cb(ms);
    ipcRenderer.on('app:live-health-ping', handler);
    return () => ipcRenderer.removeListener('app:live-health-ping', handler);
  },
  onUpdateStatus: (cb: (ev: UpdateStatusEvent) => void) => {
    const handler = (_: unknown, ev: UpdateStatusEvent) => cb(ev);
    ipcRenderer.on('app:update-status', handler);
    return () => ipcRenderer.removeListener('app:update-status', handler);
  },
  checkForUpdates: () => ipcRenderer.invoke('app:check-updates'),
  installDownloadedUpdate: () => ipcRenderer.invoke('app:install-update'),

  getNetworkSummary: () => ipcRenderer.invoke('net:summary'),
  startIpScan: (cidr: string) => ipcRenderer.invoke('net:ip-scan:start', cidr),
  stopIpScan: (scanId: string) => ipcRenderer.invoke('net:ip-scan:stop', scanId),
  onIpScanProgress: (cb: (event: ScanProgressEvent) => void) => {
    const handler = (_: unknown, payload: ScanProgressEvent) => cb(payload);
    ipcRenderer.on('net:ip-scan:progress', handler);
    return () => ipcRenderer.removeListener('net:ip-scan:progress', handler);
  },
  sendWakeOnLan: (mac: string) => ipcRenderer.invoke('net:wol', mac),

  startSpeedtest: (profile?: SpeedtestProfile) =>
    ipcRenderer.invoke('net:speedtest:start', profile ?? 'standard'),
  stopSpeedtest: (testId: string) => ipcRenderer.invoke('net:speedtest:stop', testId),
  onSpeedtestProgress: (cb: (event: SpeedtestProgressEvent) => void) => {
    const handler = (_: unknown, payload: SpeedtestProgressEvent) => cb(payload);
    ipcRenderer.on('net:speedtest:progress', handler);
    return () => ipcRenderer.removeListener('net:speedtest:progress', handler);
  },

  getMonitorSnapshot: () => ipcRenderer.invoke('monitor:snapshot'),
  addWatchTarget: (input) => ipcRenderer.invoke('monitor:add-watch', input),
  removeWatchTarget: (id: string) => ipcRenderer.invoke('monitor:remove-watch', id),
  runWatchlistNow: () => ipcRenderer.invoke('monitor:run-now'),
  onMonitorSnapshot: (cb: (snap: MonitorSnapshot) => void) => {
    const handler = (_: unknown, snap: MonitorSnapshot) => cb(snap);
    ipcRenderer.on('monitor:updated', handler);
    return () => ipcRenderer.removeListener('monitor:updated', handler);
  },
  recordSpeedHistory: (entry: Omit<ScheduledSpeedLogEntry, 'id'>) =>
    ipcRenderer.invoke('monitor:record-speed', entry),
  clearOutageHistory: () => ipcRenderer.invoke('monitor:clear-outages'),

  startPortScan: (target: string, portsSpec: string) =>
    ipcRenderer.invoke('net:port-scan:start', target, portsSpec),
  stopPortScan: (scanId: string) => ipcRenderer.invoke('net:port-scan:stop', scanId),
  onPortScanProgress: (cb: (event: PortScanProgressEvent) => void) => {
    const handler = (_: unknown, payload: PortScanProgressEvent) => cb(payload);
    ipcRenderer.on('net:port-scan:progress', handler);
    return () => ipcRenderer.removeListener('net:port-scan:progress', handler);
  },
  startEchoListener: (port: number, mode: 'http' | 'tcp') =>
    ipcRenderer.invoke('net:echo:start', port, mode),
  stopEchoListener: () => ipcRenderer.invoke('net:echo:stop'),
  onEchoListenerStatus: (cb: (status: EchoListenerStatus) => void) => {
    const handler = (_: unknown, status: EchoListenerStatus) => cb(status);
    ipcRenderer.on('net:echo:status', handler);
    return () => ipcRenderer.removeListener('net:echo:status', handler);
  },

  dnsLookup: (domain: string, recordType: DnsRecordType, resolver: string) =>
    ipcRenderer.invoke('net:dns-lookup', domain, recordType, resolver),
  checkDnsLeak: () => ipcRenderer.invoke('net:dns-leak'),

  startTraceroute: (target: string, options: { resolveHostnames: boolean; maxHops: number }) =>
    ipcRenderer.invoke('net:traceroute:start', target, options),
  stopTraceroute: (traceId: string) => ipcRenderer.invoke('net:traceroute:stop', traceId),
  onTracerouteEvent: (cb: (event: TracerouteEvent) => void) => {
    const handler = (_: unknown, payload: TracerouteEvent) => cb(payload);
    ipcRenderer.on('net:traceroute:event', handler);
    return () => ipcRenderer.removeListener('net:traceroute:event', handler);
  },
  discoverPathMtu: (target: string) => ipcRenderer.invoke('net:path-mtu', target),

  inspectSslAndWhois: (target: string) => ipcRenderer.invoke('net:ssl-whois', target),
  getInterfacesAndConnections: () => ipcRenderer.invoke('net:interfaces-connections'),
  probeHttpEndpoint: (req: HttpProbeRequest) => ipcRenderer.invoke('net:http-probe', req),
  scanWifiNetworks: () => ipcRenderer.invoke('net:wifi-scan'),
  generateHealthReport: () => ipcRenderer.invoke('net:health-report'),
};

contextBridge.exposeInMainWorld('netpulse', api);
