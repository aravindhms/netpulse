import dgram from 'node:dgram';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import tls from 'node:tls';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import type {
  ActiveConnectionItem,
  EchoListenerHit,
  EchoListenerStatus,
  NetworkConnectionsSnapshot,
  PortScanItem,
  PortScanProgressEvent,
  ProcessTrafficSummary,
  SslInfo,
  SslWhoisResult,
  SystemInterfaceInfo,
  WhoisInfo,
} from '../../src/types/network';
import { isPrivateOrReservedIp, lookupIpGeoAsn } from './httpWifiService';

const execFileAsync = promisify(execFile);

const SERVICE_NAMES: Record<number, string> = {
  20: 'FTP-Data',
  21: 'FTP',
  22: 'SSH',
  23: 'Telnet',
  25: 'SMTP',
  53: 'DNS',
  80: 'HTTP',
  110: 'POP3',
  111: 'RPCBind',
  123: 'NTP',
  135: 'MSRPC',
  139: 'NetBIOS',
  143: 'IMAP',
  443: 'HTTPS',
  445: 'SMB',
  465: 'SMTPS',
  554: 'RTSP',
  587: 'Submission',
  631: 'IPP / Print',
  993: 'IMAPS',
  995: 'POP3S',
  1433: 'MSSQL',
  1521: 'Oracle DB',
  1883: 'MQTT',
  2049: 'NFS',
  2375: 'Docker',
  3000: 'Dev HTTP',
  3306: 'MySQL',
  3389: 'RDP',
  5000: 'UPnP / Flask',
  5173: 'Vite Dev',
  5432: 'PostgreSQL',
  5672: 'RabbitMQ',
  5900: 'VNC',
  6379: 'Redis',
  8000: 'HTTP Alt',
  8008: 'Google Cast',
  8009: 'Cast TLS',
  8080: 'HTTP Proxy',
  8443: 'HTTPS Alt',
  8883: 'MQTT TLS',
  9000: 'Sonar / PHP-FPM',
  9090: 'Prometheus',
  9100: 'JetDirect Print',
  9200: 'Elasticsearch',
  27017: 'MongoDB',
  62078: 'iOS Lockdownd',
};

function parsePortsSpec(spec: string): number[] {
  const ports = new Set<number>();
  const parts = spec
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const rangeMatch = part.match(/^(\d{1,5})\s*-\s*(\d{1,5})$/);
    if (rangeMatch) {
      const start = Math.max(1, parseInt(rangeMatch[1], 10));
      const end = Math.min(65535, parseInt(rangeMatch[2], 10));
      if (start <= end) {
        for (let p = start; p <= end && ports.size < 2048; p++) {
          ports.add(p);
        }
      }
      continue;
    }
    const single = parseInt(part, 10);
    if (!Number.isNaN(single) && single >= 1 && single <= 65535 && ports.size < 2048) {
      ports.add(single);
    }
  }

  return Array.from(ports).sort((a, b) => a - b);
}

async function scanSinglePort(
  target: string,
  port: number,
  timeoutMs = 750
): Promise<PortScanItem> {
  const service = SERVICE_NAMES[port] ?? 'TCP';
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const t0 = performance.now();
    let settled = false;
    let banner = '';

    const finish = (state: 'open' | 'closed' | 'timeout', latencyMs: number | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        port,
        service,
        state,
        latencyMs,
        banner: banner.trim() || undefined,
      });
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      const latency = Math.round((performance.now() - t0) * 10) / 10;
      // Wait briefly for greeting banner (SSH/FTP/SMTP) or send lightweight HTTP HEAD
      if (port === 80 || port === 8080 || port === 8000 || port === 3000 || port === 5173) {
        socket.write(`HEAD / HTTP/1.0\r\nHost: ${target}\r\n\r\n`);
      }
      const bannerTimer = setTimeout(() => finish('open', latency), 180);
      socket.once('data', (chunk) => {
        clearTimeout(bannerTimer);
        const text = chunk.toString('utf8').replace(/[\r\n]+/g, ' ').slice(0, 90);
        banner = text;
        finish('open', latency);
      });
    });

    socket.once('timeout', () => finish('timeout', null));
    socket.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED') finish('closed', null);
      else finish('timeout', null);
    });

    socket.connect(port, target);
  });
}

const activePortScans = new Map<string, AbortController>();

export async function startPortScan(
  targetInput: string,
  portsSpec: string,
  emit: (ev: PortScanProgressEvent) => void
): Promise<{ scanId: string; total: number }> {
  const target = targetInput.trim().replace(/^https?:\/\//i, '').split('/')[0];
  const ports = parsePortsSpec(portsSpec);
  if (!target) throw new Error('Enter a valid target host or IP');
  if (ports.length === 0) throw new Error('Specify at least one valid port (1-65535)');

  const scanId = randomUUID();
  const controller = new AbortController();
  activePortScans.set(scanId, controller);

  (async () => {
    const results: PortScanItem[] = [];
    let scanned = 0;
    let cursor = 0;
    const total = ports.length;
    const concurrency = 40;

    const push = (done: boolean) => {
      const sorted = [...results].sort((a, b) => a.port - b.port);
      emit({ scanId, target, scanned, total, done, ports: sorted });
    };

    push(false);

    const worker = async () => {
      while (!controller.signal.aborted) {
        const idx = cursor++;
        if (idx >= total) break;
        const item = await scanSinglePort(target, ports[idx]);
        scanned++;
        if (item.state === 'open' || total <= 100) {
          results.push(item);
        }
        if (scanned % 10 === 0 || scanned === total) {
          push(false);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
    activePortScans.delete(scanId);
    push(true);
  })().catch((err) => {
    activePortScans.delete(scanId);
    emit({
      scanId,
      target,
      scanned: 0,
      total: ports.length,
      done: true,
      ports: [],
      error: err instanceof Error ? err.message : 'Port scan failed',
    });
  });

  return { scanId, total: ports.length };
}

export function stopPortScan(scanId: string): void {
  const controller = activePortScans.get(scanId);
  if (controller) {
    controller.abort();
    activePortScans.delete(scanId);
  }
}

// ---------------- Wake-on-LAN ----------------
export async function sendWakeOnLan(macInput: string): Promise<{ ok: boolean; error?: string }> {
  const hex = macInput.replace(/[^0-9a-fA-F]/g, '');
  if (hex.length !== 12) {
    return { ok: false, error: 'Invalid MAC address format' };
  }
  const macBytes = Buffer.from(hex, 'hex');
  const magic = Buffer.concat([
    Buffer.alloc(6, 0xff),
    ...Array.from({ length: 16 }, () => macBytes),
  ]);

  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    socket.bind(0, () => {
      socket.setBroadcast(true);
      socket.send(magic, 9, '255.255.255.255', (err) => {
        socket.close();
        if (err) resolve({ ok: false, error: err.message });
        else resolve({ ok: true });
      });
    });
    socket.on('error', (err) => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve({ ok: false, error: err.message });
    });
  });
}

// ---------------- SSL Certificate + RDAP/WHOIS Inspector ----------------
async function inspectTlsCertificate(host: string, port = 443): Promise<SslInfo> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host,
        port,
        servername: net.isIP(host) ? undefined : host,
        rejectUnauthorized: false,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate(false);
          const protocol = socket.getProtocol();
          const cipherInfo = socket.getCipher();
          const validFrom = cert.valid_from ?? '';
          const validTo = cert.valid_to ?? '';
          const expiryMs = Date.parse(validTo);
          const daysRemaining = Number.isNaN(expiryMs)
            ? 0
            : Math.round((expiryMs - Date.now()) / (1000 * 60 * 60 * 24));

          const sans = (cert.subjectaltname ?? '')
            .split(',')
            .map((s) => s.trim().replace(/^DNS:/i, ''))
            .filter(Boolean);

          const firstStr = (val: string | string[] | undefined): string | undefined =>
            Array.isArray(val) ? val[0] : val;

          const issuerOrg = firstStr(cert.issuer?.O) || firstStr(cert.issuer?.CN) || 'Unknown Issuer';
          const issuerCountry = firstStr(cert.issuer?.C);
          const issuerName = issuerOrg + (issuerCountry ? ` (${issuerCountry})` : '');

          const warnings: string[] = [];
          if (!socket.authorized) warnings.push(`Untrusted chain (${socket.authorizationError ?? 'unverified'})`);
          if (daysRemaining <= 0) warnings.push('Certificate expired');
          else if (daysRemaining <= 14) warnings.push(`Expires soon (${daysRemaining} days)`);
          if (protocol && (protocol.includes('TLSv1.0') || protocol.includes('TLSv1.1') || protocol.includes('SSL'))) {
            warnings.push(`Legacy protocol ${protocol}`);
          }
          const cipherName = cipherInfo?.name ?? '';
          if (/RC4|3DES|DES-CBC|MD5|EXPORT/i.test(cipherName)) {
            warnings.push(`Weak cipher ${cipherName}`);
          }

          let grade: SslInfo['grade'] = 'A+';
          if (daysRemaining <= 0 || /TLSv1\.0|SSL/i.test(protocol ?? '')) grade = 'F';
          else if (!socket.authorized) grade = 'C';
          else if (warnings.length > 0) grade = 'B';
          else if (protocol !== 'TLSv1.3') grade = 'A';

          const info: SslInfo = {
            host,
            port,
            authorized: socket.authorized,
            authorizationError: socket.authorizationError
              ? String(socket.authorizationError)
              : undefined,
            protocol,
            cipher: cipherInfo?.name ?? null,
            grade,
            warnings,
            subjectCN: firstStr(cert.subject?.CN) ?? host,
            issuer: issuerName,
            validFrom,
            validTo,
            daysRemaining,
            serialNumber: cert.serialNumber ?? '—',
            fingerprint256: cert.fingerprint256 ?? '—',
            sans,
          };
          socket.end();
          resolve(info);
        } catch (err) {
          socket.destroy();
          resolve({
            host,
            port,
            authorized: false,
            protocol: null,
            cipher: null,
            grade: 'F',
            warnings: ['Failed to parse certificate'],
            subjectCN: host,
            issuer: '—',
            validFrom: '',
            validTo: '',
            daysRemaining: 0,
            serialNumber: '—',
            fingerprint256: '—',
            sans: [],
            error: err instanceof Error ? err.message : 'Failed to parse certificate',
          });
        }
      }
    );

    socket.setTimeout(4500, () => {
      socket.destroy();
      resolve({
        host,
        port,
        authorized: false,
        protocol: null,
        cipher: null,
        grade: 'F',
        warnings: ['TLS connection timed out'],
        subjectCN: host,
        issuer: '—',
        validFrom: '',
        validTo: '',
        daysRemaining: 0,
        serialNumber: '—',
        fingerprint256: '—',
        sans: [],
        error: 'TLS connection timed out',
      });
    });

    socket.on('error', (err) => {
      resolve({
        host,
        port,
        authorized: false,
        protocol: null,
        cipher: null,
        grade: 'F',
        warnings: [err.message],
        subjectCN: host,
        issuer: '—',
        validFrom: '',
        validTo: '',
        daysRemaining: 0,
        serialNumber: '—',
        fingerprint256: '—',
        sans: [],
        error: err.message,
      });
    });
  });
}

function extractRootDomain(host: string): string {
  const clean = host.toLowerCase().replace(/^www\./, '');
  const parts = clean.split('.').filter(Boolean);
  if (parts.length <= 2) return clean;
  const twoLevelTlds = new Set(['co.uk', 'org.uk', 'com.au', 'co.in', 'org.in', 'co.jp']);
  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (twoLevelTlds.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

async function rawPort43Whois(server: string, query: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let data = '';
    socket.setTimeout(4500);
    socket.connect(43, server, () => {
      socket.write(`${query}\r\n`);
    });
    socket.on('data', (chunk) => {
      data += chunk.toString('utf8');
    });
    socket.on('end', () => resolve(data));
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('WHOIS timeout'));
    });
    socket.on('error', (err) => reject(err));
  });
}

async function queryWhoisOrRdap(domain: string): Promise<WhoisInfo> {
  if (net.isIP(domain)) {
    return { domain, statuses: [], nameservers: [], source: 'none', error: 'WHOIS domain lookup skipped for raw IP' };
  }

  const rootDomain = extractRootDomain(domain);

  // 1. Try RDAP (modern JSON standard)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(rootDomain)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/rdap+json, application/json' },
    });
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as {
        status?: string[];
        events?: Array<{ eventAction?: string; eventDate?: string }>;
        nameservers?: Array<{ ldhName?: string }>;
        entities?: Array<{
          roles?: string[];
          vcardArray?: [string, Array<[string, Record<string, unknown>, string, string]>];
        }>;
      };

      const findEvent = (action: string) =>
        json.events?.find((e) => e.eventAction?.toLowerCase() === action)?.eventDate;

      let registrar: string | undefined;
      const regEntity = json.entities?.find((e) => e.roles?.includes('registrar'));
      const fnField = regEntity?.vcardArray?.[1]?.find((f) => f[0] === 'fn');
      if (fnField && typeof fnField[3] === 'string') {
        registrar = fnField[3];
      }

      return {
        domain: rootDomain,
        registrar,
        createdDate: findEvent('registration'),
        updatedDate: findEvent('last changed'),
        expiryDate: findEvent('expiration'),
        statuses: json.status ?? [],
        nameservers: (json.nameservers ?? [])
          .map((n) => n.ldhName)
          .filter((n): n is string => Boolean(n)),
        source: 'rdap',
      };
    }
  } catch {
    // Fallback to raw port-43 WHOIS
  }

  // 2. Fallback to IANA -> Referral Port-43 WHOIS
  try {
    const iana = await rawPort43Whois('whois.iana.org', rootDomain);
    const refer = iana.match(/^refer:\s*(\S+)/im)?.[1]?.trim();
    const raw = refer ? await rawPort43Whois(refer, rootDomain) : iana;

    const registrar = raw.match(/Registrar:\s*(.+)/i)?.[1]?.trim();
    const createdDate = raw.match(/Creation Date:\s*(.+)/i)?.[1]?.trim();
    const expiryDate = raw.match(/Registry Expiry Date:\s*(.+)/i)?.[1]?.trim();
    const updatedDate = raw.match(/Updated Date:\s*(.+)/i)?.[1]?.trim();
    const nameservers = Array.from(
      new Set(
        Array.from(raw.matchAll(/Name Server:\s*(\S+)/gi)).map((m) => m[1].toLowerCase())
      )
    );
    const statuses = Array.from(raw.matchAll(/Domain Status:\s*(\S+)/gi)).map((m) => m[1]);

    return {
      domain: rootDomain,
      registrar,
      createdDate,
      updatedDate,
      expiryDate,
      statuses,
      nameservers,
      rawText: raw.slice(0, 4000),
      source: 'whois',
    };
  } catch (err) {
    return {
      domain: rootDomain,
      statuses: [],
      nameservers: [],
      source: 'none',
      error: err instanceof Error ? err.message : 'WHOIS lookup unavailable',
    };
  }
}

export async function inspectSslAndWhois(targetInput: string): Promise<SslWhoisResult> {
  const clean = targetInput.trim().replace(/^https?:\/\//i, '').split('/')[0];
  const [host, portStr] = clean.split(':');
  const port = portStr ? Math.min(65535, Math.max(1, parseInt(portStr, 10) || 443)) : 443;

  const [ssl, whois] = await Promise.all([
    inspectTlsCertificate(host, port),
    queryWhoisOrRdap(host),
  ]);

  return { target: clean, ssl, whois };
}

// ---------------- System Interfaces & Active Netstat Connections ----------------
let prevNetBytes: { rx: number; tx: number; ts: number } | null = null;

async function readInterfaceByteCounters(): Promise<{ rx: number; tx: number } | null> {
  try {
    const { stdout } = await execFileAsync('netstat', ['-e'], { windowsHide: true, timeout: 2500 });
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.trim().match(/^Bytes\s+(\d+)\s+(\d+)/i);
      if (m) {
        return { rx: Number(m[1]), tx: Number(m[2]) };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function getInterfacesAndConnections(): Promise<NetworkConnectionsSnapshot> {
  const ifacesRaw = os.networkInterfaces();
  const interfaces: SystemInterfaceInfo[] = [];
  for (const [name, list] of Object.entries(ifacesRaw)) {
    if (!list) continue;
    for (const info of list) {
      interfaces.push({
        name,
        family: info.family,
        address: info.address,
        netmask: info.netmask,
        cidr: info.cidr ?? null,
        mac: info.mac ? info.mac.toUpperCase() : '—',
        internal: info.internal,
      });
    }
  }

  const pidMap = new Map<number, string>();
  const [tasksRes, netstatRes, bytesNow] = await Promise.all([
    execFileAsync('tasklist', ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 3500 }).catch(
      () => ({ stdout: '' })
    ),
    execFileAsync('netstat', ['-ano'], {
      windowsHide: true,
      timeout: 4500,
      maxBuffer: 4 * 1024 * 1024,
    }).catch(() => ({ stdout: '' })),
    readInterfaceByteCounters(),
  ]);

  let rxKbps: number | null = null;
  let txKbps: number | null = null;
  const now = Date.now();
  if (bytesNow) {
    if (prevNetBytes && now > prevNetBytes.ts) {
      const dtSec = (now - prevNetBytes.ts) / 1000;
      rxKbps = Math.max(0, Math.round(((bytesNow.rx - prevNetBytes.rx) / 1024 / dtSec) * 10) / 10);
      txKbps = Math.max(0, Math.round(((bytesNow.tx - prevNetBytes.tx) / 1024 / dtSec) * 10) / 10);
    }
    prevNetBytes = { rx: bytesNow.rx, tx: bytesNow.tx, ts: now };
  }

  for (const line of tasksRes.stdout.split(/\r?\n/)) {
    const m = line.match(/^"([^"]+)","(\d+)"/);
    if (m) pidMap.set(parseInt(m[2], 10), m[1]);
  }

  const connections: ActiveConnectionItem[] = [];
  for (const line of netstatRes.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('TCP') && !trimmed.startsWith('UDP')) continue;
    const cols = trimmed.split(/\s+/);
    if (cols[0] === 'TCP' && cols.length >= 5) {
      const localSplit = cols[1].lastIndexOf(':');
      const remoteSplit = cols[2].lastIndexOf(':');
      const pid = parseInt(cols[4], 10);
      connections.push({
        protocol: 'TCP',
        localAddress: cols[1].slice(0, localSplit),
        localPort: cols[1].slice(localSplit + 1),
        remoteAddress: cols[2].slice(0, remoteSplit),
        remotePort: cols[2].slice(remoteSplit + 1),
        state: cols[3],
        pid,
        processName: pidMap.get(pid) ?? `PID ${pid}`,
      });
    } else if (cols[0] === 'UDP' && cols.length >= 4) {
      const localSplit = cols[1].lastIndexOf(':');
      const pid = parseInt(cols[3], 10);
      connections.push({
        protocol: 'UDP',
        localAddress: cols[1].slice(0, localSplit),
        localPort: cols[1].slice(localSplit + 1),
        remoteAddress: '*',
        remotePort: '*',
        state: 'BOUND',
        pid,
        processName: pidMap.get(pid) ?? `PID ${pid}`,
      });
    }
  }

  const uniqueExternalIps = Array.from(
    new Set(
      connections
        .filter(
          (c) =>
            c.state === 'ESTABLISHED' &&
            net.isIPv4(c.remoteAddress) &&
            !isPrivateOrReservedIp(c.remoteAddress)
        )
        .map((c) => c.remoteAddress)
    )
  ).slice(0, 12);

  const geoMap = new Map<string, string>();
  await Promise.all(
    uniqueExternalIps.map(async (ip) => {
      const geo = await lookupIpGeoAsn(ip);
      if (geo) {
        geoMap.set(ip, [geo.org || geo.asn, geo.countryCode].filter(Boolean).join(' · '));
      }
    })
  );

  const procMap = new Map<string, ProcessTrafficSummary>();
  for (const c of connections) {
    if (geoMap.has(c.remoteAddress)) {
      c.remoteGeo = geoMap.get(c.remoteAddress);
    }
    const existing = procMap.get(c.processName) ?? {
      processName: c.processName,
      socketCount: 0,
      establishedCount: 0,
      listeningCount: 0,
    };
    existing.socketCount += 1;
    if (c.state === 'ESTABLISHED') existing.establishedCount += 1;
    if (c.state === 'LISTENING' || c.state === 'BOUND') existing.listeningCount += 1;
    procMap.set(c.processName, existing);
  }

  const topProcesses = Array.from(procMap.values())
    .sort((a, b) => b.socketCount - a.socketCount)
    .slice(0, 12);

  return {
    interfaces,
    connections,
    topProcesses,
    rxKbps,
    txKbps,
    capturedAt: now,
  };
}

// ---------------- Local TCP / HTTP Echo Listener ----------------
let echoServer: http.Server | net.Server | null = null;
let echoState: EchoListenerStatus = {
  running: false,
  port: null,
  mode: 'http',
  hits: [],
};

export async function stopEchoListener(): Promise<EchoListenerStatus> {
  if (echoServer) {
    await new Promise<void>((resolve) => {
      echoServer?.close(() => resolve());
      setTimeout(resolve, 400);
    });
    echoServer = null;
  }
  echoState = { ...echoState, running: false, port: null };
  return echoState;
}

export async function startEchoListener(
  port: number,
  mode: 'http' | 'tcp',
  emit: (status: EchoListenerStatus) => void
): Promise<EchoListenerStatus> {
  await stopEchoListener();

  const validPort = Math.min(65535, Math.max(1024, Math.floor(port) || 8088));
  echoState = { running: false, port: validPort, mode, hits: [] };

  const pushHit = (hit: EchoListenerHit) => {
    echoState = {
      ...echoState,
      hits: [hit, ...echoState.hits].slice(0, 40),
    };
    emit({ ...echoState, hits: [...echoState.hits] });
  };

  return new Promise((resolve) => {
    if (mode === 'http') {
      const srv = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8').slice(0, 300);
          pushHit({
            id: randomUUID(),
            timestamp: Date.now(),
            remoteIp: req.socket.remoteAddress ?? '—',
            remotePort: req.socket.remotePort ?? 0,
            preview: `${req.method} ${req.url}${body ? ` · ${body}` : ''}`,
          });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              service: 'NetPulse Echo Listener',
              method: req.method,
              url: req.url,
              timestamp: Date.now(),
            })
          );
        });
      });

      srv.on('error', (err) => {
        echoServer = null;
        echoState = { running: false, port: null, mode, hits: [], error: err.message };
        emit(echoState);
        resolve(echoState);
      });

      srv.listen(validPort, '0.0.0.0', () => {
        echoServer = srv;
        echoState = { running: true, port: validPort, mode, hits: [] };
        emit(echoState);
        resolve(echoState);
      });
    } else {
      const srv = net.createServer((socket) => {
        pushHit({
          id: randomUUID(),
          timestamp: Date.now(),
          remoteIp: socket.remoteAddress ?? '—',
          remotePort: socket.remotePort ?? 0,
          preview: 'TCP connection opened',
        });
        socket.on('data', (chunk) => {
          const preview = chunk.toString('utf8').replace(/[\r\n]+/g, ' ').slice(0, 200);
          pushHit({
            id: randomUUID(),
            timestamp: Date.now(),
            remoteIp: socket.remoteAddress ?? '—',
            remotePort: socket.remotePort ?? 0,
            preview: preview || `<${chunk.length} bytes>`,
          });
          socket.write(chunk);
        });
      });

      srv.on('error', (err) => {
        echoServer = null;
        echoState = { running: false, port: null, mode, hits: [], error: err.message };
        emit(echoState);
        resolve(echoState);
      });

      srv.listen(validPort, '0.0.0.0', () => {
        echoServer = srv;
        echoState = { running: true, port: validPort, mode, hits: [] };
        emit(echoState);
        resolve(echoState);
      });
    }
  });
}
