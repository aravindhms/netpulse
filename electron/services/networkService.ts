import os from 'node:os';
import dns from 'node:dns';
import { execFile, spawn, ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import type {
  DnsLeakResult,
  DnsLookupResult,
  DnsRecordItem,
  DnsRecordType,
  LanServiceItem,
  NetworkSummary,
  PathMtuResult,
  PingResult,
  ScanProgressEvent,
  ScannedHost,
  SpeedtestProfile,
  SpeedtestProgressEvent,
  TracerouteEvent,
  TracerouteHop,
} from '../../src/types/network';
import { lookupMacVendor } from '../oui';
import {
  discoverMdnsNames,
  discoverSsdpDevices,
  inferDeviceType,
  peekHttpDeviceInfo,
  probeTcpPort,
  queryNetBiosName,
  windowsPingResolve,
} from './lanDiscovery';
import { lookupIpGeoAsn } from './httpWifiService';

const execFileAsync = promisify(execFile);

const HOST_REGEX = /^[a-zA-Z0-9._:-]{1,253}$/;
const IPV4_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isValidTarget(target: string): boolean {
  const clean = target.trim();
  return clean.length > 0 && HOST_REGEX.test(clean) && !clean.startsWith('-');
}

function ipToInt(ip: string): number {
  return (
    ip
      .split('.')
      .reduce((acc, octet) => ((acc << 8) | (parseInt(octet, 10) & 0xff)) >>> 0, 0) >>> 0
  );
}

function intToIp(num: number): string {
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff,
  ].join('.');
}

function maskToPrefix(mask: string): number {
  const num = ipToInt(mask);
  let bits = 0;
  for (let i = 31; i >= 0; i--) {
    if ((num & (1 << i)) !== 0) bits++;
    else break;
  }
  return bits;
}

function computeCidr(ip: string, mask: string): string {
  const prefix = maskToPrefix(mask);
  const maskInt = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  const network = (ipToInt(ip) & maskInt) >>> 0;
  return `${intToIp(network)}/${prefix}`;
}

export async function getNetworkSummary(): Promise<NetworkSummary> {
  const ifaces = os.networkInterfaces();
  let chosen: {
    name: string;
    ip: string;
    netmask: string;
    mac: string;
  } | null = null;

  // Prefer active non-internal IPv4 interface; prioritize Wi-Fi / Ethernet over virtual adapters
  const candidates: Array<{ name: string; ip: string; netmask: string; mac: string; score: number }> = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        let score = 10;
        const lower = name.toLowerCase();
        if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('ethernet')) score += 20;
        if (lower.includes('vethernet') || lower.includes('virtual') || lower.includes('wsl') || lower.includes('vmware') || lower.includes('docker')) {
          score -= 15;
        }
        if (info.address.startsWith('169.254.')) score -= 20;
        candidates.push({
          name,
          ip: info.address,
          netmask: info.netmask,
          mac: info.mac ? info.mac.toUpperCase() : '—',
          score,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 0) {
    chosen = candidates[0];
  }

  let gateway = '—';
  try {
    const { stdout } = await execFileAsync('route', ['print', '-4', '0.0.0.0'], {
      windowsHide: true,
      timeout: 3000,
    });
    const routes: Array<{ gw: string; ifaceIp: string; metric: number }> = [];
    for (const line of stdout.split(/\r?\n/)) {
      const m = line
        .trim()
        .match(/^0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)/);
      if (m) {
        routes.push({ gw: m[1], ifaceIp: m[2], metric: parseInt(m[3], 10) });
      }
    }
    routes.sort((a, b) => a.metric - b.metric);
    if (routes.length > 0) {
      gateway = routes[0].gw;
      const matching = candidates.find((c) => c.ip === routes[0].ifaceIp);
      if (matching) chosen = matching;
    }
  } catch {
    // Fallback below if route command fails
  }

  let publicIp: string | null = null;
  let isp: string | undefined;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('https://ipwho.is/', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as { ip?: string; connection?: { isp?: string }; success?: boolean };
      if (data.ip) {
        publicIp = data.ip;
        isp = data.connection?.isp;
      }
    }
  } catch {
    // Fallback simple endpoint
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      const res = await fetch('https://api.ipify.org?format=json', { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as { ip?: string };
        publicIp = data.ip ?? null;
      }
    } catch {
      publicIp = null;
    }
  }

  const localIp = chosen?.ip ?? '127.0.0.1';
  const subnetMask = chosen?.netmask ?? '255.255.255.0';
  const cidr = computeCidr(localIp, subnetMask);

  return {
    localIp,
    subnetMask,
    cidr,
    gateway,
    interfaceName: chosen?.name ?? 'Loopback',
    macAddress: chosen?.mac ?? '—',
    publicIp,
    isp,
  };
}

export async function pingSingle(host: string, timeoutMs = 900): Promise<PingResult> {
  const clean = host.trim();
  if (!isValidTarget(clean)) {
    return { host: clean, alive: false, latencyMs: null, timestamp: Date.now() };
  }

  try {
    const { stdout } = await execFileAsync(
      'ping',
      ['-n', '1', '-w', String(timeoutMs), clean],
      { windowsHide: true, timeout: timeoutMs + 1200 }
    );
    const timeMatch = stdout.match(/time[=<]\s*(\d+(?:\.\d+)?)\s*ms/i);
    if (timeMatch) {
      const val = stdout.includes('time<1ms') ? 0.5 : parseFloat(timeMatch[1]);
      return {
        host: clean,
        alive: true,
        latencyMs: Math.round(val * 10) / 10,
        timestamp: Date.now(),
      };
    }
    if (/TTL=/i.test(stdout)) {
      return { host: clean, alive: true, latencyMs: 1, timestamp: Date.now() };
    }
    return { host: clean, alive: false, latencyMs: null, timestamp: Date.now() };
  } catch {
    return { host: clean, alive: false, latencyMs: null, timestamp: Date.now() };
  }
}

export async function pingBatch(hosts: string[]): Promise<PingResult[]> {
  const unique = Array.from(new Set(hosts.map((h) => h.trim()).filter(isValidTarget))).slice(0, 16);
  return Promise.all(unique.map((h) => pingSingle(h, 900)));
}

async function getArpTable(localIp?: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const args = localIp && IPV4_REGEX.test(localIp) ? ['-a', '-N', localIp] : ['-a'];
    const { stdout } = await execFileAsync('arp', args, { windowsHide: true, timeout: 3000 });
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.trim().match(/^(\d+\.\d+\.\d+\.\d+)\s+([0-9a-f]{2}(?:-[0-9a-f]{2}){5})\s+/i);
      if (m) {
        const mac = m[2].replace(/-/g, ':').toUpperCase();
        if (mac !== 'FF:FF:FF:FF:FF:FF' && !mac.startsWith('01:00:5E')) {
          map.set(m[1], mac);
        }
      }
    }
  } catch {
    // Ignore ARP failure
  }
  return map;
}

async function reverseLookupWithTimeout(ip: string, timeoutMs = 600): Promise<string> {
  try {
    const result = await Promise.race<string[]>([
      dns.promises.reverse(ip),
      new Promise<string[]>((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
    return result[0] ?? '—';
  } catch {
    return '—';
  }
}

function expandCidrTargets(cidrInput: string): string[] {
  const trimmed = cidrInput.trim();
  const [ipPart, prefixPart] = trimmed.split('/');
  if (!IPV4_REGEX.test(ipPart)) {
    throw new Error('Invalid IPv4 CIDR format (example: 192.168.1.0/24)');
  }
  const prefix = prefixPart ? parseInt(prefixPart, 10) : 24;
  if (Number.isNaN(prefix) || prefix < 22 || prefix > 32) {
    throw new Error('CIDR prefix must be between /22 and /32 (max 1024 hosts)');
  }
  if (prefix === 32) return [ipPart];

  const maskInt = (~0 << (32 - prefix)) >>> 0;
  const base = (ipToInt(ipPart) & maskInt) >>> 0;
  const hostCount = Math.pow(2, 32 - prefix);
  const ips: string[] = [];
  // Skip network (.0) and broadcast (.255) for prefixes <= 30
  const start = prefix <= 30 ? 1 : 0;
  const end = prefix <= 30 ? hostCount - 1 : hostCount;
  for (let i = start; i < end; i++) {
    ips.push(intToIp((base + i) >>> 0));
  }
  return ips;
}

const activeScans = new Map<string, AbortController>();

export async function startIpScan(
  cidr: string,
  emit: (ev: ScanProgressEvent) => void
): Promise<{ scanId: string; total: number }> {
  const targets = expandCidrTargets(cidr);
  const scanId = randomUUID();
  const controller = new AbortController();
  activeScans.set(scanId, controller);

  const summary = await getNetworkSummary();

  // Run async scan loop in background
  (async () => {
    const discovered = new Map<string, ScannedHost>();
    const discoveredServices: LanServiceItem[] = [];
    let scanned = 0;
    const total = targets.length;
    const concurrency = 32;
    let cursor = 0;

    // Seed self immediately if inside target list
    if (targets.includes(summary.localIp)) {
      const selfVendor = lookupMacVendor(summary.macAddress);
      discovered.set(summary.localIp, {
        ip: summary.localIp,
        mac: summary.macAddress,
        vendor: selfVendor,
        hostname: os.hostname(),
        deviceType: 'This PC',
        detail: summary.interfaceName,
        openPorts: [],
        latencyMs: 0,
        status: 'self',
        alive: true,
      });
    }

    const emitSnapshot = (phase: ScanProgressEvent['phase'], done: boolean) => {
      const sorted = Array.from(discovered.values()).sort((a, b) => ipToInt(a.ip) - ipToInt(b.ip));
      emit({
        scanId,
        scanned,
        total,
        phase,
        done,
        hosts: sorted,
        services: done ? [...discoveredServices] : undefined,
      });
    };

    emitSnapshot('sweeping', false);

    // Kick off SSDP discovery in parallel during sweep
    const ssdpPromise = discoverSsdpDevices(1100);

    const worker = async () => {
      while (!controller.signal.aborted) {
        const idx = cursor++;
        if (idx >= total) break;
        const ip = targets[idx];
        // Run ICMP + quick TCP 80/443 poke in parallel so firewalled hosts populate ARP too
        const [res, httpOpen] = await Promise.all([
          pingSingle(ip, 340),
          probeTcpPort(ip, 80, 200),
        ]);
        scanned++;

        if ((res.alive || httpOpen) && !controller.signal.aborted) {
          const isSelf = ip === summary.localIp;
          const isGw = ip === summary.gateway;
          discovered.set(ip, {
            ip,
            mac: isSelf ? summary.macAddress : '—',
            vendor: isSelf ? lookupMacVendor(summary.macAddress) : 'Identifying...',
            hostname: isSelf ? os.hostname() : '—',
            deviceType: isSelf ? 'This PC' : isGw ? 'Router / Gateway' : 'Scanning...',
            openPorts: httpOpen ? [80] : [],
            latencyMs: isSelf ? 0 : res.latencyMs,
            status: isSelf ? 'self' : isGw ? 'gateway' : 'online',
            alive: true,
          });
        }

        if (scanned % 12 === 0 || scanned === total) {
          emitSnapshot('sweeping', false);
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));

    if (controller.signal.aborted) {
      activeScans.delete(scanId);
      emitSnapshot('done', true);
      return;
    }

    emitSnapshot('identifying', false);

    // Enrich discovered hosts with interface-scoped ARP MACs (catches ICMP-silent devices too)
    const arpMap = await getArpTable(summary.localIp);
    const targetSet = new Set(targets);
    for (const [ip, mac] of arpMap.entries()) {
      if (targetSet.has(ip) && !discovered.has(ip)) {
        discovered.set(ip, {
          ip,
          mac,
          vendor: lookupMacVendor(mac),
          hostname: '—',
          deviceType: ip === summary.gateway ? 'Router / Gateway' : 'Identifying...',
          openPorts: [],
          latencyMs: null,
          status: ip === summary.gateway ? 'gateway' : 'online',
          alive: true,
        });
      }
    }

    const discoveredIps = Array.from(discovered.keys());
    const [ssdpMap, mdnsMap] = await Promise.all([
      ssdpPromise,
      discoverMdnsNames(discoveredIps, 950),
    ]);

    const PEEK_PORTS = [22, 80, 443, 445, 3389, 8008, 8080, 9100, 62078];

    await Promise.all(
      Array.from(discovered.values()).map(async (host) => {
        if (host.ip === summary.localIp) {
          host.deviceType = 'This PC';
          return;
        }

        const arpMac = arpMap.get(host.ip);
        if (arpMac) {
          host.mac = arpMac;
          host.vendor = lookupMacVendor(arpMac);
        } else if (host.mac === '—') {
          host.vendor = 'L3 Routed / No ARP';
        }

        const ssdp = ssdpMap.get(host.ip);
        const mdns = mdnsMap.get(host.ip);

        if (ssdp?.friendlyName || ssdp?.model) {
          discoveredServices.push({
            ip: host.ip,
            name: ssdp.friendlyName || ssdp.model || host.ip,
            protocol: 'SSDP',
            serviceType: ssdp.manufacturer ? `${ssdp.manufacturer} UPnP` : 'UPnP Device',
            url: host.openPorts.includes(80)
              ? `http://${host.ip}`
              : host.openPorts.includes(443)
              ? `https://${host.ip}`
              : undefined,
          });
        }
        if (mdns?.serviceLabel || mdns?.hostname) {
          discoveredServices.push({
            ip: host.ip,
            name: mdns.serviceLabel || mdns.hostname || host.ip,
            protocol: 'mDNS',
            serviceType: mdns.serviceLabel ? 'Bonjour / mDNS' : '.local Host',
            url: host.openPorts.includes(80)
              ? `http://${host.ip}`
              : host.openPorts.includes(443)
              ? `https://${host.ip}`
              : undefined,
          });
        }

        // Concurrent name & port identification
        const [nbnsName, dnsName, portResults] = await Promise.all([
          queryNetBiosName(host.ip, 350),
          reverseLookupWithTimeout(host.ip, 450),
          Promise.all(
            PEEK_PORTS.map(async (p) => ({
              port: p,
              open: await probeTcpPort(host.ip, p, 240),
            }))
          ),
        ]);

        host.openPorts = portResults.filter((r) => r.open).map((r) => r.port);

        let resolvedName =
          mdns?.hostname ||
          nbnsName ||
          (dnsName !== '—' ? dnsName : null) ||
          ssdp?.friendlyName ||
          null;

        if (!resolvedName) {
          resolvedName = await windowsPingResolve(host.ip);
        }

        host.hostname = resolvedName ? resolvedName.replace(/\.$/, '') : '—';

        // Check HTTP title if web UI is open (routers, printers, cameras, NAS)
        let httpBanner: { title?: string; server?: string } | null = null;
        if (host.openPorts.includes(80)) {
          httpBanner = await peekHttpDeviceInfo(host.ip, 80);
          discoveredServices.push({
            ip: host.ip,
            name: httpBanner?.title || host.hostname !== '—' ? (httpBanner?.title ?? host.hostname) : host.ip,
            protocol: 'HTTP',
            serviceType: 'Web Admin (HTTP :80)',
            url: `http://${host.ip}`,
            port: 80,
          });
        } else if (host.openPorts.includes(443)) {
          discoveredServices.push({
            ip: host.ip,
            name: host.hostname !== '—' ? host.hostname : host.ip,
            protocol: 'HTTP',
            serviceType: 'HTTPS Web (:443)',
            url: `https://${host.ip}`,
            port: 443,
          });
        } else if (host.openPorts.includes(8080)) {
          httpBanner = await peekHttpDeviceInfo(host.ip, 8080);
          discoveredServices.push({
            ip: host.ip,
            name: httpBanner?.title || host.ip,
            protocol: 'HTTP',
            serviceType: 'HTTP Alt (:8080)',
            url: `http://${host.ip}:8080`,
            port: 8080,
          });
        }

        // If vendor was unknown or generic, SSDP manufacturer can refine it
        if (
          (host.vendor === 'Unknown Vendor' || host.vendor === 'Private / Randomized MAC') &&
          ssdp?.manufacturer
        ) {
          host.vendor = `${ssdp.manufacturer} (UPnP)`;
        }

        const detailParts: string[] = [];
        if (ssdp?.model) detailParts.push(ssdp.model);
        else if (httpBanner?.title) detailParts.push(httpBanner.title);
        else if (mdns?.serviceLabel) detailParts.push(mdns.serviceLabel);
        else if (httpBanner?.server) detailParts.push(httpBanner.server);
        if (host.openPorts.length > 0) {
          detailParts.push(`Ports: ${host.openPorts.join(', ')}`);
        }
        host.detail = detailParts.join(' · ') || undefined;

        host.deviceType = inferDeviceType({
          isSelf: false,
          isGateway: host.status === 'gateway',
          vendor: host.vendor,
          hostname: host.hostname,
          friendlyName: `${ssdp?.friendlyName ?? ''} ${ssdp?.model ?? ''} ${httpBanner?.title ?? ''}`,
          openPorts: host.openPorts,
        });
      })
    );

    activeScans.delete(scanId);
    emitSnapshot('done', true);
  })().catch((err) => {
    activeScans.delete(scanId);
    emit({
      scanId,
      scanned: 0,
      total: targets.length,
      phase: 'done',
      done: true,
      hosts: [],
      error: err instanceof Error ? err.message : 'Scan failed',
    });
  });

  return { scanId, total: targets.length };
}

export function stopIpScan(scanId: string): void {
  const controller = activeScans.get(scanId);
  if (controller) {
    controller.abort();
    activeScans.delete(scanId);
  }
}

// ---------------- Speedtest (Cloudflare Edge Telemetry + Bufferbloat) ----------------
const activeSpeedtests = new Map<string, AbortController>();

function computeBufferbloatGrade(
  idleMs: number | null,
  dlMs: number | null,
  ulMs: number | null
): SpeedtestProgressEvent['bufferbloatGrade'] {
  if (idleMs === null) return null;
  const worstLoaded = Math.max(dlMs ?? idleMs, ulMs ?? idleMs);
  const delta = Math.max(0, worstLoaded - idleMs);
  if (delta <= 15) return 'A+';
  if (delta <= 35) return 'A';
  if (delta <= 80) return 'B';
  if (delta <= 160) return 'C';
  return 'D';
}

export function startSpeedtest(
  profile: SpeedtestProfile,
  emit: (ev: SpeedtestProgressEvent) => void
): { testId: string } {
  const testId = randomUUID();
  const controller = new AbortController();
  activeSpeedtests.set(testId, controller);

  const durations: Record<SpeedtestProfile, { dlMs: number; ulMs: number; probes: number }> = {
    quick: { dlMs: 3500, ulMs: 3000, probes: 5 },
    standard: { dlMs: 6500, ulMs: 5500, probes: 8 },
    extended: { dlMs: 10000, ulMs: 8500, probes: 10 },
  };
  const cfg = durations[profile] ?? durations.standard;

  const state: SpeedtestProgressEvent = {
    testId,
    profile,
    stage: 'ping',
    pingMs: null,
    jitterMs: null,
    loadedPingDlMs: null,
    loadedPingUlMs: null,
    bufferbloatGrade: null,
    downloadMbps: null,
    uploadMbps: null,
    liveMbps: 0,
    progress: 2,
    samples: [],
    serverLabel: `Cloudflare Edge (${profile})`,
  };

  const pushState = () => emit({ ...state, samples: [...state.samples] });

  const probeLatencyOnce = async (): Promise<number | null> => {
    try {
      const t0 = performance.now();
      const res = await fetch(`https://speed.cloudflare.com/__down?bytes=0&p=${Date.now()}`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      await res.arrayBuffer();
      return performance.now() - t0;
    } catch {
      return null;
    }
  };

  (async () => {
    pushState();

    // 1. Idle Ping & Jitter phase
    const rtts: number[] = [];
    for (let i = 0; i < cfg.probes; i++) {
      if (controller.signal.aborted) throw new Error('CANCELLED');
      const dt = await probeLatencyOnce();
      if (dt !== null && i > 0) rtts.push(dt);
      state.progress = 2 + Math.round(((i + 1) / cfg.probes) * 14);
      if (rtts.length > 0) {
        const sorted = [...rtts].sort((a, b) => a - b);
        state.pingMs = Math.round(sorted[Math.floor(sorted.length / 2)] * 10) / 10;
        const diffs: number[] = [];
        for (let j = 1; j < rtts.length; j++) diffs.push(Math.abs(rtts[j] - rtts[j - 1]));
        state.jitterMs =
          diffs.length > 0
            ? Math.round((diffs.reduce((a, b) => a + b, 0) / diffs.length) * 10) / 10
            : 0;
      }
      pushState();
    }

    // 2. Download phase across 3 concurrent streams + loaded latency probe
    state.stage = 'download';
    pushState();

    const dlStart = performance.now();
    const dlDurationMs = cfg.dlMs;
    let dlBytesTotal = 0;
    let dlWindowBytes = 0;
    let dlWindowStart = performance.now();
    let dlSteadyBytes = 0;
    let dlSteadyStart = 0;
    const dlSamples: number[] = [];
    const dlLoadedPings: number[] = [];

    const dlLoadedTimer = setInterval(async () => {
      if (controller.signal.aborted) return;
      const dt = await probeLatencyOnce();
      if (dt !== null && !controller.signal.aborted) {
        dlLoadedPings.push(dt);
        const avg = dlLoadedPings.reduce((a, b) => a + b, 0) / dlLoadedPings.length;
        state.loadedPingDlMs = Math.round(avg * 10) / 10;
        state.bufferbloatGrade = computeBufferbloatGrade(
          state.pingMs,
          state.loadedPingDlMs,
          state.loadedPingUlMs
        );
      }
    }, 900);

    const dlTimer = setInterval(() => {
      if (controller.signal.aborted) return;
      const now = performance.now();
      const elapsed = now - dlStart;
      const winDt = Math.max(50, now - dlWindowStart) / 1000;
      const instMbps = (dlWindowBytes * 8) / (winDt * 1_000_000);
      dlWindowBytes = 0;
      dlWindowStart = now;

      if (elapsed > 600) {
        dlSamples.push(instMbps);
      }

      const smoothed =
        dlSamples.length > 0
          ? dlSamples.slice(-4).reduce((a, b) => a + b, 0) / Math.min(4, dlSamples.length)
          : instMbps;

      state.liveMbps = Math.round(smoothed * 10) / 10;
      state.downloadMbps = state.liveMbps;
      state.progress = 16 + Math.min(42, Math.round((elapsed / dlDurationMs) * 42));
      state.samples.push({ t: Math.round(elapsed), mbps: state.liveMbps, stage: 'download' });
      pushState();
    }, 200);

    const dlWorker = async (workerIdx: number) => {
      let iter = 0;
      while (!controller.signal.aborted && performance.now() - dlStart < dlDurationMs) {
        const chunkBytes = iter === 0 ? 4_000_000 : 20_000_000;
        iter++;
        try {
          const res = await fetch(
            `https://speed.cloudflare.com/__down?bytes=${chunkBytes}&w=${workerIdx}_${iter}`,
            { signal: controller.signal, cache: 'no-store' }
          );
          if (!res.body) break;
          const reader = res.body.getReader();
          while (!controller.signal.aborted && performance.now() - dlStart < dlDurationMs) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              const now = performance.now();
              dlBytesTotal += value.byteLength;
              dlWindowBytes += value.byteLength;
              if (now - dlStart > 600) {
                if (dlSteadyStart === 0) dlSteadyStart = now;
                dlSteadyBytes += value.byteLength;
              }
            }
          }
          await reader.cancel().catch(() => {});
        } catch (e) {
          if (controller.signal.aborted) break;
          throw e;
        }
      }
    };

    try {
      await Promise.all([dlWorker(0), dlWorker(1), dlWorker(2)]);
    } finally {
      clearInterval(dlTimer);
      clearInterval(dlLoadedTimer);
    }

    if (controller.signal.aborted) throw new Error('CANCELLED');

    const dlFinalElapsed = Math.max(0.5, (performance.now() - (dlSteadyStart || dlStart)) / 1000);
    const finalDlBytes = dlSteadyBytes > 0 ? dlSteadyBytes : dlBytesTotal;
    state.downloadMbps = Math.round(((finalDlBytes * 8) / (dlFinalElapsed * 1_000_000)) * 10) / 10;

    // 3. Upload phase across 2 concurrent streams + loaded latency probe
    state.stage = 'upload';
    state.liveMbps = 0;
    pushState();

    const ulStart = performance.now();
    const ulDurationMs = cfg.ulMs;
    let ulBytesTotal = 0;
    let ulWindowBytes = 0;
    let ulWindowStart = performance.now();
    const ulSamples: number[] = [];
    const ulLoadedPings: number[] = [];
    const payload = new Uint8Array(1_000_000);
    for (let i = 0; i < payload.length; i += 64) {
      payload[i] = (i * 17) & 0xff;
    }

    const ulLoadedTimer = setInterval(async () => {
      if (controller.signal.aborted) return;
      const dt = await probeLatencyOnce();
      if (dt !== null && !controller.signal.aborted) {
        ulLoadedPings.push(dt);
        const avg = ulLoadedPings.reduce((a, b) => a + b, 0) / ulLoadedPings.length;
        state.loadedPingUlMs = Math.round(avg * 10) / 10;
        state.bufferbloatGrade = computeBufferbloatGrade(
          state.pingMs,
          state.loadedPingDlMs,
          state.loadedPingUlMs
        );
      }
    }, 900);

    const ulTimer = setInterval(() => {
      if (controller.signal.aborted) return;
      const now = performance.now();
      const elapsed = now - ulStart;
      const winDt = Math.max(50, now - ulWindowStart) / 1000;
      const instMbps = (ulWindowBytes * 8) / (winDt * 1_000_000);
      ulWindowBytes = 0;
      ulWindowStart = now;

      if (instMbps > 0) ulSamples.push(instMbps);
      const smoothed =
        ulSamples.length > 0
          ? ulSamples.slice(-4).reduce((a, b) => a + b, 0) / Math.min(4, ulSamples.length)
          : state.liveMbps;

      state.liveMbps = Math.round(smoothed * 10) / 10;
      state.uploadMbps = state.liveMbps;
      state.progress = 58 + Math.min(40, Math.round((elapsed / ulDurationMs) * 40));
      state.samples.push({ t: Math.round(elapsed), mbps: state.liveMbps, stage: 'upload' });
      pushState();
    }, 250);

    const ulWorker = async () => {
      while (!controller.signal.aborted && performance.now() - ulStart < ulDurationMs) {
        try {
          const res = await fetch('https://speed.cloudflare.com/__up', {
            method: 'POST',
            body: payload,
            signal: controller.signal,
            cache: 'no-store',
          });
          await res.text().catch(() => {});
          ulBytesTotal += payload.byteLength;
          ulWindowBytes += payload.byteLength;
        } catch (e) {
          if (controller.signal.aborted) break;
          throw e;
        }
      }
    };

    try {
      await Promise.all([ulWorker(), ulWorker()]);
    } finally {
      clearInterval(ulTimer);
      clearInterval(ulLoadedTimer);
    }

    if (controller.signal.aborted) throw new Error('CANCELLED');

    const ulFinalElapsed = Math.max(0.5, (performance.now() - ulStart) / 1000);
    state.uploadMbps = Math.round(((ulBytesTotal * 8) / (ulFinalElapsed * 1_000_000)) * 10) / 10;
    state.bufferbloatGrade = computeBufferbloatGrade(
      state.pingMs,
      state.loadedPingDlMs,
      state.loadedPingUlMs
    );
    state.liveMbps = 0;
    state.progress = 100;
    state.stage = 'complete';
    activeSpeedtests.delete(testId);
    pushState();
  })().catch((err) => {
    activeSpeedtests.delete(testId);
    if (controller.signal.aborted || (err instanceof Error && err.message === 'CANCELLED')) {
      state.stage = 'cancelled';
      state.liveMbps = 0;
      pushState();
      return;
    }
    state.stage = 'error';
    state.liveMbps = 0;
    state.error = err instanceof Error ? err.message : 'Speedtest connection failed';
    pushState();
  });

  return { testId };
}

export function stopSpeedtest(testId: string): void {
  const controller = activeSpeedtests.get(testId);
  if (controller) {
    controller.abort();
    activeSpeedtests.delete(testId);
  }
}

// ---------------- DNS Lookup (UDP + DoH + Leak Check) ----------------
const RESOLVER_LABELS: Record<string, string> = {
  system: 'System Default',
  '1.1.1.1': 'Cloudflare (1.1.1.1)',
  '8.8.8.8': 'Google (8.8.8.8)',
  '9.9.9.9': 'Quad9 (9.9.9.9)',
  'doh:cloudflare': 'Cloudflare DoH',
  'doh:google': 'Google DoH',
};

const DNS_TYPE_CODES: Record<Exclude<DnsRecordType, 'ALL'>, number> = {
  A: 1,
  NS: 2,
  CNAME: 5,
  SOA: 6,
  MX: 15,
  TXT: 16,
  AAAA: 28,
};

async function queryDohEndpoint(
  endpoint: string,
  domain: string,
  type: Exclude<DnsRecordType, 'ALL'>
): Promise<DnsRecordItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(
      `${endpoint}?name=${encodeURIComponent(domain)}&type=${encodeURIComponent(type)}`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/dns-json' },
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      Answer?: Array<{ type: number; TTL?: number; data?: string }>;
    };
    const expectedCode = DNS_TYPE_CODES[type];
    const out: DnsRecordItem[] = [];
    for (const ans of json.Answer ?? []) {
      if (ans.type !== expectedCode || !ans.data) continue;
      let val = ans.data.replace(/^"|"$/g, '');
      let priority: number | undefined;
      if (type === 'MX') {
        const parts = val.split(/\s+/);
        if (parts.length >= 2) {
          priority = parseInt(parts[0], 10);
          val = parts.slice(1).join(' ');
        }
      }
      out.push({ type, value: val, ttl: ans.TTL, priority });
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

export async function dnsLookup(
  domainInput: string,
  recordType: DnsRecordType,
  resolverInput: string
): Promise<DnsLookupResult> {
  const domain = domainInput.trim().replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
  const resolverKey = resolverInput.trim() || 'system';
  const isDoh = resolverKey.startsWith('doh:');
  const resolverLabel = RESOLVER_LABELS[resolverKey] ?? `Custom (${resolverKey})`;

  if (!domain || !HOST_REGEX.test(domain)) {
    return {
      domain: domainInput,
      resolver: resolverKey,
      resolverLabel,
      transport: isDoh ? 'doh' : 'udp',
      durationMs: 0,
      records: [],
      error: 'Enter a valid domain name (e.g. cloudflare.com)',
    };
  }

  const typesToQuery: Array<Exclude<DnsRecordType, 'ALL'>> =
    recordType === 'ALL'
      ? ['A', 'AAAA', 'CNAME', 'MX', 'TXT', 'NS', 'SOA']
      : [recordType];

  const t0 = performance.now();
  const records: DnsRecordItem[] = [];
  let fatalError: string | undefined;

  if (isDoh) {
    const endpoint =
      resolverKey === 'doh:google'
        ? 'https://dns.google/resolve'
        : 'https://cloudflare-dns.com/dns-query';
    await Promise.all(
      typesToQuery.map(async (t) => {
        try {
          const items = await queryDohEndpoint(endpoint, domain, t);
          records.push(...items);
        } catch (err) {
          if (recordType !== 'ALL') {
            fatalError = err instanceof Error ? err.message : 'DoH query failed';
          }
        }
      })
    );
  } else {
    const resolver = new dns.promises.Resolver({ timeout: 4000, tries: 2 });
    if (resolverKey !== 'system') {
      if (!IPV4_REGEX.test(resolverKey)) {
        return {
          domain,
          resolver: resolverKey,
          resolverLabel,
          transport: 'udp',
          durationMs: 0,
          records: [],
          error: 'Custom resolver must be a valid IPv4 address',
        };
      }
      resolver.setServers([resolverKey]);
    }

    await Promise.all(
      typesToQuery.map(async (t) => {
        try {
          switch (t) {
            case 'A': {
              const res = await resolver.resolve4(domain, { ttl: true });
              for (const r of res) records.push({ type: 'A', value: r.address, ttl: r.ttl });
              break;
            }
            case 'AAAA': {
              const res = await resolver.resolve6(domain, { ttl: true });
              for (const r of res) records.push({ type: 'AAAA', value: r.address, ttl: r.ttl });
              break;
            }
            case 'CNAME': {
              const res = await resolver.resolveCname(domain);
              for (const r of res) records.push({ type: 'CNAME', value: r });
              break;
            }
            case 'MX': {
              const res = await resolver.resolveMx(domain);
              for (const r of res)
                records.push({ type: 'MX', value: r.exchange, priority: r.priority });
              break;
            }
            case 'TXT': {
              const res = await resolver.resolveTxt(domain);
              for (const r of res) records.push({ type: 'TXT', value: r.join('') });
              break;
            }
            case 'NS': {
              const res = await resolver.resolveNs(domain);
              for (const r of res) records.push({ type: 'NS', value: r });
              break;
            }
            case 'SOA': {
              const res = await resolver.resolveSoa(domain);
              records.push({
                type: 'SOA',
                value: `${res.nsname} (${res.hostmaster}) serial ${res.serial}`,
                ttl: res.minttl,
              });
              break;
            }
          }
        } catch (err) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (recordType !== 'ALL' && code && code !== 'ENODATA') {
            fatalError = `${code}: ${(err as Error).message}`;
          } else if (code === 'ENOTFOUND' || code === 'ETIMEOUT') {
            fatalError = `${code}: Could not resolve ${domain}`;
          }
        }
      })
    );
  }

  const durationMs = Math.round((performance.now() - t0) * 10) / 10;
  const order: Record<string, number> = { A: 1, AAAA: 2, CNAME: 3, MX: 4, NS: 5, TXT: 6, SOA: 7 };
  records.sort((a, b) => (order[a.type] ?? 99) - (order[b.type] ?? 99));

  return {
    domain,
    resolver: resolverKey,
    resolverLabel,
    transport: isDoh ? 'doh' : 'udp',
    durationMs,
    records,
    error: records.length === 0 ? fatalError : undefined,
  };
}

export async function checkDnsLeak(): Promise<DnsLeakResult> {
  const systemServers = dns.getServers();
  const detectedResolvers: DnsLeakResult['detectedResolvers'] = [];

  try {
    // Query Google's TXT echo record through the OS system resolver to expose egress recursive DNS IP
    const txt = await dns.promises.resolveTxt('o-o.myaddr.l.google.com');
    const flat = txt.flat();
    for (const entry of flat) {
      if (IPV4_REGEX.test(entry)) {
        const geo = await lookupIpGeoAsn(entry);
        detectedResolvers.push({
          ip: entry,
          org: geo?.org ?? geo?.asn,
          country: geo?.countryCode,
        });
      }
    }
  } catch {
    // Ignore if blocked
  }

  const usesIspDns = systemServers.some(
    (s) => s.startsWith('192.168.') || s.startsWith('10.') || s.startsWith('172.')
  );

  return {
    systemServers,
    detectedResolvers,
    warning: usesIspDns
      ? 'OS is configured to use local router/ISP DNS rather than encrypted DoH.'
      : undefined,
  };
}

// ---------------- Traceroute ----------------
const activeTraces = new Map<string, ChildProcess>();

function parseTracertLine(line: string): TracerouteHop | null {
  const trimmed = line.trim();
  const hopMatch = trimmed.match(/^(\d{1,2})\s+(.+)$/);
  if (!hopMatch) return null;

  const hopNum = parseInt(hopMatch[1], 10);
  const rest = hopMatch[2];

  // Extract up to 3 probe tokens (either `<1 ms`, `12 ms`, or `*`)
  const rtts: Array<number | null> = [];
  let remainder = rest;
  for (let i = 0; i < 3; i++) {
    const rttMatch = remainder.match(/^\s*(<1|\d+(?:\.\d+)?)\s*ms\b(.*)$/i);
    if (rttMatch) {
      rtts.push(rttMatch[1] === '<1' ? 0.5 : parseFloat(rttMatch[1]));
      remainder = rttMatch[2].trim();
      continue;
    }
    const starMatch = remainder.match(/^\s*\*(.*)$/);
    if (starMatch) {
      rtts.push(null);
      remainder = starMatch[1].trim();
      continue;
    }
    break;
  }

  if (rtts.length === 0) return null;

  const validRtts = rtts.filter((v): v is number => v !== null);
  const avgMs =
    validRtts.length > 0
      ? Math.round((validRtts.reduce((a, b) => a + b, 0) / validRtts.length) * 10) / 10
      : null;

  const timedOut = validRtts.length === 0;
  let ip: string | null = null;
  let hostname: string | null = null;

  if (!timedOut && remainder) {
    const hostBracket = remainder.match(/^([^\s\[]+)\s+\[([^\]]+)\]$/);
    if (hostBracket) {
      hostname = hostBracket[1];
      ip = hostBracket[2];
    } else if (IPV4_REGEX.test(remainder) || remainder.includes(':')) {
      ip = remainder;
    } else if (!/timed out/i.test(remainder)) {
      hostname = remainder;
    }
  }

  return {
    hop: hopNum,
    ip,
    hostname,
    rtts,
    avgMs,
    timedOut,
    raw: line,
  };
}

export function startTraceroute(
  targetInput: string,
  options: { resolveHostnames: boolean; maxHops: number },
  emit: (ev: TracerouteEvent) => void
): { traceId: string } {
  const target = targetInput.trim();
  const traceId = randomUUID();

  if (!isValidTarget(target)) {
    setTimeout(() => {
      emit({ traceId, target, done: true, error: 'Invalid host or IP address' });
    }, 10);
    return { traceId };
  }

  const maxHops = Math.min(40, Math.max(5, options.maxHops || 30));
  const args: string[] = [];
  if (!options.resolveHostnames) args.push('-d');
  args.push('-h', String(maxHops), '-w', '1200', target);

  const child = spawn('tracert', args, { windowsHide: true });
  activeTraces.set(traceId, child);

  let buffer = '';
  const pendingGeo: Array<Promise<void>> = [];

  const emitHopWithGeo = (hop: TracerouteHop) => {
    emit({ traceId, target, hop, done: false });
    if (hop.ip) {
      const targetIp = hop.ip;
      const p = lookupIpGeoAsn(targetIp).then((geo) => {
        if (geo && activeTraces.has(traceId)) {
          emit({
            traceId,
            target,
            hop: { ...hop, ...geo },
            done: false,
          });
        }
      });
      pendingGeo.push(p);
    }
  };

  child.stdout.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const hop = parseTracertLine(line);
      if (hop) {
        emitHopWithGeo(hop);
      }
    }
  });

  let stderrText = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderrText += chunk.toString('utf8');
  });

  child.on('close', async (code) => {
    if (buffer.trim()) {
      const hop = parseTracertLine(buffer);
      if (hop) emitHopWithGeo(hop);
    }
    await Promise.allSettled(pendingGeo);
    activeTraces.delete(traceId);
    emit({
      traceId,
      target,
      done: true,
      error: code && code !== 0 && stderrText.trim() ? stderrText.trim() : undefined,
    });
  });

  child.on('error', (err) => {
    activeTraces.delete(traceId);
    emit({ traceId, target, done: true, error: err.message });
  });

  return { traceId };
}

export function stopTraceroute(traceId: string): void {
  const child = activeTraces.get(traceId);
  if (child) {
    child.kill();
    activeTraces.delete(traceId);
  }
}

// ---------------- Path MTU Discovery ----------------
export async function discoverPathMtu(targetInput: string): Promise<PathMtuResult> {
  const target = targetInput.trim();
  if (!isValidTarget(target)) {
    return {
      target,
      maxPayloadBytes: 0,
      mtuBytes: 0,
      standardEthernetOk: false,
      note: 'Invalid target host or IP',
      error: 'Invalid target host or IP',
    };
  }

  const probePayload = async (size: number): Promise<'ok' | 'frag' | 'timeout'> => {
    try {
      const { stdout } = await execFileAsync(
        'ping',
        ['-n', '1', '-f', '-l', String(size), '-w', '650', target],
        { windowsHide: true, timeout: 1400 }
      );
      if (/needs to be fragmented|DF set/i.test(stdout)) return 'frag';
      if (/TTL=/i.test(stdout) || /time[=<]/i.test(stdout)) return 'ok';
      return 'timeout';
    } catch (err) {
      const out = String((err as { stdout?: string }).stdout ?? '');
      if (/needs to be fragmented|DF set/i.test(out)) return 'frag';
      return 'timeout';
    }
  };

  // Fast check for standard Ethernet 1472 (+28 = 1500)
  const check1472 = await probePayload(1472);
  if (check1472 === 'ok') {
    return {
      target,
      maxPayloadBytes: 1472,
      mtuBytes: 1500,
      standardEthernetOk: true,
      note: 'Standard 1500-byte Ethernet Path MTU supported without fragmentation.',
    };
  }

  // Binary search between 500 and 1471
  let low = 500;
  let high = 1471;
  let best = 0;

  // Verify reachability at 500 first
  const baseline = await probePayload(500);
  if (baseline === 'timeout') {
    return {
      target,
      maxPayloadBytes: 0,
      mtuBytes: 0,
      standardEthernetOk: false,
      note: 'Host did not reply to ICMP DF probes.',
      error: 'Host blocked or timed out on ICMP probes',
    };
  }
  best = 500;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const res = await probePayload(mid);
    if (res === 'ok') {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  const mtuBytes = best + 28;
  return {
    target,
    maxPayloadBytes: best,
    mtuBytes,
    standardEthernetOk: mtuBytes >= 1500,
    note:
      mtuBytes >= 1492
        ? `PPPoE / DSL MTU (${mtuBytes} bytes) detected.`
        : `Reduced MTU (${mtuBytes} bytes) — likely VPN, WireGuard, or tunnel overhead.`,
  };
}
