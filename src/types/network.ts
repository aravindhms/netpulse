export type ToolId =
  | 'ip-scanner'
  | 'speedtest'
  | 'realtime-graph'
  | 'port-scanner'
  | 'dns-lookup'
  | 'traceroute'
  | 'ssl-whois'
  | 'http-probe'
  | 'wifi-analyzer'
  | 'net-info';

export type ThemeMode = 'dark' | 'light';

export interface AppSettings {
  theme: ThemeMode;
  minimizeToTray: boolean;
  lastTool: ToolId;
}

export interface NetworkSummary {
  localIp: string;
  subnetMask: string;
  cidr: string;
  gateway: string;
  interfaceName: string;
  macAddress: string;
  publicIp: string | null;
  isp?: string;
}

export interface ScannedHost {
  ip: string;
  mac: string;
  vendor: string;
  hostname: string;
  deviceType: string;
  detail?: string;
  openPorts: number[];
  latencyMs: number | null;
  status: 'online' | 'gateway' | 'self';
  alive: boolean;
}

export interface ScanProgressEvent {
  scanId: string;
  scanned: number;
  total: number;
  phase: 'sweeping' | 'identifying' | 'done';
  done: boolean;
  hosts: ScannedHost[];
  error?: string;
}

export type SpeedtestProfile = 'quick' | 'standard' | 'extended';

export interface SpeedtestProgressEvent {
  testId: string;
  profile: SpeedtestProfile;
  stage: 'idle' | 'ping' | 'download' | 'upload' | 'complete' | 'error' | 'cancelled';
  pingMs: number | null;
  jitterMs: number | null;
  loadedPingDlMs: number | null;
  loadedPingUlMs: number | null;
  bufferbloatGrade: 'A+' | 'A' | 'B' | 'C' | 'D' | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  liveMbps: number;
  progress: number;
  samples: Array<{ t: number; mbps: number; stage: 'download' | 'upload' }>;
  serverLabel?: string;
  error?: string;
}

export interface PingResult {
  host: string;
  alive: boolean;
  latencyMs: number | null;
  timestamp: number;
}

export type DnsRecordType = 'ALL' | 'A' | 'AAAA' | 'MX' | 'TXT' | 'CNAME' | 'NS' | 'SOA';

export interface DnsRecordItem {
  type: Exclude<DnsRecordType, 'ALL'>;
  value: string;
  ttl?: number;
  priority?: number;
}

export interface DnsLookupResult {
  domain: string;
  resolver: string;
  resolverLabel: string;
  durationMs: number;
  records: DnsRecordItem[];
  error?: string;
}

export interface TracerouteHop {
  hop: number;
  ip: string | null;
  hostname: string | null;
  rtts: Array<number | null>;
  avgMs: number | null;
  timedOut: boolean;
  raw: string;
  asn?: string;
  org?: string;
  countryCode?: string;
  city?: string;
}

export interface TracerouteEvent {
  traceId: string;
  target: string;
  hop?: TracerouteHop;
  done: boolean;
  error?: string;
}

export interface PortScanItem {
  port: number;
  service: string;
  state: 'open' | 'closed' | 'timeout';
  latencyMs: number | null;
  banner?: string;
}

export interface PortScanProgressEvent {
  scanId: string;
  target: string;
  scanned: number;
  total: number;
  done: boolean;
  ports: PortScanItem[];
  error?: string;
}

export interface SslInfo {
  host: string;
  port: number;
  authorized: boolean;
  authorizationError?: string;
  protocol: string | null;
  cipher: string | null;
  subjectCN: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  serialNumber: string;
  fingerprint256: string;
  sans: string[];
  error?: string;
}

export interface WhoisInfo {
  domain: string;
  registrar?: string;
  createdDate?: string;
  updatedDate?: string;
  expiryDate?: string;
  statuses: string[];
  nameservers: string[];
  rawText?: string;
  source: 'rdap' | 'whois' | 'none';
  error?: string;
}

export interface SslWhoisResult {
  target: string;
  ssl: SslInfo;
  whois: WhoisInfo;
}

export interface SystemInterfaceInfo {
  name: string;
  family: string;
  address: string;
  netmask: string;
  cidr: string | null;
  mac: string;
  internal: boolean;
}

export interface ActiveConnectionItem {
  protocol: 'TCP' | 'UDP';
  localAddress: string;
  localPort: string;
  remoteAddress: string;
  remotePort: string;
  state: string;
  pid: number;
  processName: string;
}

export interface NetworkConnectionsSnapshot {
  interfaces: SystemInterfaceInfo[];
  connections: ActiveConnectionItem[];
  capturedAt: number;
}

export interface HttpProbeRequest {
  url: string;
  method: 'GET' | 'HEAD' | 'POST';
}

export interface HttpProbeResult {
  url: string;
  method: string;
  ok: boolean;
  statusCode: number | null;
  statusText: string;
  remoteIp: string | null;
  httpVersion: string | null;
  tlsProtocol: string | null;
  sizeBytes: number;
  timings: {
    dnsMs: number;
    tcpMs: number;
    tlsMs: number;
    ttfbMs: number;
    transferMs: number;
    totalMs: number;
  };
  headers: Record<string, string>;
  bodyPreview: string;
  error?: string;
}

export interface WifiInterfaceInfo {
  name: string;
  state: string;
  ssid?: string;
  bssid?: string;
  radioType?: string;
  authentication?: string;
  cipher?: string;
  channel?: number;
  band?: string;
  receiveRateMbps?: number;
  transmitRateMbps?: number;
  signalPct?: number;
}

export interface WifiNetworkBssid {
  ssid: string;
  bssid: string;
  signalPct: number;
  channel: number;
  band: '2.4 GHz' | '5 GHz' | '6 GHz' | 'Unknown';
  radioType: string;
  authentication: string;
}

export interface WifiScanSnapshot {
  available: boolean;
  message?: string;
  activeInterface: WifiInterfaceInfo | null;
  networks: WifiNetworkBssid[];
  scannedAt: number;
}

export interface NetPulseAPI {
  windowControl: (action: 'minimize' | 'maximize' | 'close') => Promise<void>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  onNavigateTool: (cb: (tool: ToolId) => void) => () => void;
  onTriggerSpeedtest: (cb: () => void) => () => void;

  getNetworkSummary: () => Promise<NetworkSummary>;
  startIpScan: (cidr: string) => Promise<{ scanId: string; total: number }>;
  stopIpScan: (scanId: string) => Promise<void>;
  onIpScanProgress: (cb: (event: ScanProgressEvent) => void) => () => void;
  sendWakeOnLan: (mac: string) => Promise<{ ok: boolean; error?: string }>;

  startSpeedtest: (profile?: SpeedtestProfile) => Promise<{ testId: string }>;
  stopSpeedtest: (testId: string) => Promise<void>;
  onSpeedtestProgress: (cb: (event: SpeedtestProgressEvent) => void) => () => void;

  pingBatch: (hosts: string[]) => Promise<PingResult[]>;

  startPortScan: (target: string, portsSpec: string) => Promise<{ scanId: string; total: number }>;
  stopPortScan: (scanId: string) => Promise<void>;
  onPortScanProgress: (cb: (event: PortScanProgressEvent) => void) => () => void;

  dnsLookup: (
    domain: string,
    recordType: DnsRecordType,
    resolver: string
  ) => Promise<DnsLookupResult>;

  startTraceroute: (target: string, options: { resolveHostnames: boolean; maxHops: number }) => Promise<{ traceId: string }>;
  stopTraceroute: (traceId: string) => Promise<void>;
  onTracerouteEvent: (cb: (event: TracerouteEvent) => void) => () => void;

  inspectSslAndWhois: (target: string) => Promise<SslWhoisResult>;
  getInterfacesAndConnections: () => Promise<NetworkConnectionsSnapshot>;
  probeHttpEndpoint: (req: HttpProbeRequest) => Promise<HttpProbeResult>;
  scanWifiNetworks: () => Promise<WifiScanSnapshot>;
}

declare global {
  interface Window {
    netpulse: NetPulseAPI;
  }
}
