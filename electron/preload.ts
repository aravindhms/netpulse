import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  DnsRecordType,
  HttpProbeRequest,
  NetPulseAPI,
  PortScanProgressEvent,
  ScanProgressEvent,
  SpeedtestProfile,
  SpeedtestProgressEvent,
  ToolId,
  TracerouteEvent,
} from '../src/types/network';

const api: NetPulseAPI = {
  windowControl: (action) => ipcRenderer.invoke('window:control', action),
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

  pingBatch: (hosts: string[]) => ipcRenderer.invoke('net:ping-batch', hosts),

  startPortScan: (target: string, portsSpec: string) =>
    ipcRenderer.invoke('net:port-scan:start', target, portsSpec),
  stopPortScan: (scanId: string) => ipcRenderer.invoke('net:port-scan:stop', scanId),
  onPortScanProgress: (cb: (event: PortScanProgressEvent) => void) => {
    const handler = (_: unknown, payload: PortScanProgressEvent) => cb(payload);
    ipcRenderer.on('net:port-scan:progress', handler);
    return () => ipcRenderer.removeListener('net:port-scan:progress', handler);
  },

  dnsLookup: (domain: string, recordType: DnsRecordType, resolver: string) =>
    ipcRenderer.invoke('net:dns-lookup', domain, recordType, resolver),

  startTraceroute: (target: string, options: { resolveHostnames: boolean; maxHops: number }) =>
    ipcRenderer.invoke('net:traceroute:start', target, options),
  stopTraceroute: (traceId: string) => ipcRenderer.invoke('net:traceroute:stop', traceId),
  onTracerouteEvent: (cb: (event: TracerouteEvent) => void) => {
    const handler = (_: unknown, payload: TracerouteEvent) => cb(payload);
    ipcRenderer.on('net:traceroute:event', handler);
    return () => ipcRenderer.removeListener('net:traceroute:event', handler);
  },

  inspectSslAndWhois: (target: string) => ipcRenderer.invoke('net:ssl-whois', target),
  getInterfacesAndConnections: () => ipcRenderer.invoke('net:interfaces-connections'),
  probeHttpEndpoint: (req: HttpProbeRequest) => ipcRenderer.invoke('net:http-probe', req),
  scanWifiNetworks: () => ipcRenderer.invoke('net:wifi-scan'),
};

contextBridge.exposeInMainWorld('netpulse', api);
