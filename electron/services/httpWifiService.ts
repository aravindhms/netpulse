import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  HttpProbeRequest,
  HttpProbeResult,
  HttpSecurityHeaderCheck,
  WifiInterfaceInfo,
  WifiNetworkBssid,
  WifiScanSnapshot,
} from '../../src/types/network';

const execFileAsync = promisify(execFile);

// ---------------- Geo / ASN Cache for Public Traceroute Hops ----------------
const geoCache = new Map<
  string,
  { asn?: string; org?: string; countryCode?: string; city?: string } | null
>();

export function isPrivateOrReservedIp(ip: string): boolean {
  if (!net.isIPv4(ip)) return ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd');
  const [a, b] = ip.split('.').map(Number);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  return false;
}

export async function lookupIpGeoAsn(
  ip: string
): Promise<{ asn?: string; org?: string; countryCode?: string; city?: string } | null> {
  if (!ip || isPrivateOrReservedIp(ip)) return null;
  if (geoCache.has(ip)) return geoCache.get(ip) ?? null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (!res.ok) {
      geoCache.set(ip, null);
      return null;
    }
    const data = (await res.json()) as {
      success?: boolean;
      country_code?: string;
      city?: string;
      connection?: { asn?: number; org?: string; isp?: string };
    };
    if (data.success === false) {
      geoCache.set(ip, null);
      return null;
    }
    const info = {
      asn: data.connection?.asn ? `AS${data.connection.asn}` : undefined,
      org: data.connection?.org || data.connection?.isp,
      countryCode: data.country_code,
      city: data.city,
    };
    geoCache.set(ip, info);
    return info;
  } catch {
    return null;
  }
}

// ---------------- HTTP / API Timing Waterfall Probe ----------------
export async function probeHttpEndpoint(req: HttpProbeRequest): Promise<HttpProbeResult> {
  let rawUrl = req.url.trim();
  if (!/^https?:\/\//i.test(rawUrl)) {
    rawUrl = `https://${rawUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      url: req.url,
      method: req.method,
      ok: false,
      statusCode: null,
      statusText: 'Invalid URL',
      remoteIp: null,
      httpVersion: null,
      tlsProtocol: null,
      sizeBytes: 0,
      timings: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: 0, transferMs: 0, totalMs: 0 },
      securityGrade: null,
      securityChecks: [],
      headers: {},
      bodyPreview: '',
      error: 'Enter a valid HTTP or HTTPS URL',
    };
  }

  const isHttps = parsed.protocol === 'https:';
  const client = isHttps ? https : http;

  return new Promise((resolve) => {
    const tStart = performance.now();
    let tDns = tStart;
    let tTcp = tStart;
    let tTls = tStart;
    let tFirstByte = tStart;
    let remoteIp: string | null = null;
    let tlsProtocol: string | null = null;
    let settled = false;

    const finish = (result: HttpProbeResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const request = client.request(
      parsed,
      {
        method: req.method || 'GET',
        timeout: 8000,
        headers: {
          'User-Agent': 'NetPulse/1.0',
          Accept: '*/*',
        },
      },
      (res) => {
        tFirstByte = performance.now();
        const chunks: Buffer[] = [];
        let totalSize = 0;

        res.on('data', (chunk: Buffer) => {
          totalSize += chunk.length;
          if (chunks.reduce((acc, c) => acc + c.length, 0) < 4096) {
            chunks.push(chunk);
          }
        });

        res.on('end', () => {
          const tEnd = performance.now();
          const dnsMs = Math.max(0, Math.round((tDns - tStart) * 10) / 10);
          const tcpMs = Math.max(0, Math.round((tTcp - tDns) * 10) / 10);
          const tlsMs = isHttps ? Math.max(0, Math.round((tTls - tTcp) * 10) / 10) : 0;
          const serverBase = isHttps ? tTls : tTcp;
          const ttfbMs = Math.max(0, Math.round((tFirstByte - serverBase) * 10) / 10);
          const transferMs = Math.max(0, Math.round((tEnd - tFirstByte) * 10) / 10);
          const totalMs = Math.max(0, Math.round((tEnd - tStart) * 10) / 10);

          const headersOut: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v !== undefined) headersOut[k] = Array.isArray(v) ? v.join(', ') : v;
          }

          const securityHeaders = [
            'strict-transport-security',
            'content-security-policy',
            'x-frame-options',
            'x-content-type-options',
            'referrer-policy',
          ];
          const securityChecks: HttpSecurityHeaderCheck[] = securityHeaders.map((h) => ({
            header: h,
            present: Boolean(headersOut[h]),
            value: headersOut[h],
          }));
          const presentCount = securityChecks.filter((c) => c.present).length;
          let securityGrade: HttpProbeResult['securityGrade'] = null;
          if (!isHttps) {
            securityGrade = 'F';
          } else if (presentCount === 5) {
            securityGrade = 'A+';
          } else if (presentCount >= 4) {
            securityGrade = 'A';
          } else if (presentCount >= 3) {
            securityGrade = 'B';
          } else if (presentCount >= 2) {
            securityGrade = 'C';
          } else if (presentCount === 1) {
            securityGrade = 'D';
          } else {
            securityGrade = 'F';
          }

          const preview = Buffer.concat(chunks).toString('utf8').slice(0, 2000);

          finish({
            url: parsed.toString(),
            method: req.method || 'GET',
            ok: (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 400,
            statusCode: res.statusCode ?? null,
            statusText: res.statusMessage ?? '',
            remoteIp,
            httpVersion: res.httpVersion ? `HTTP/${res.httpVersion}` : null,
            tlsProtocol,
            sizeBytes: totalSize,
            securityGrade,
            securityChecks,
            timings: { dnsMs, tcpMs, tlsMs, ttfbMs, transferMs, totalMs },
            headers: headersOut,
            bodyPreview: preview,
          });
        });
      }
    );

    request.on('socket', (socket) => {
      remoteIp = socket.remoteAddress ?? null;
      socket.on('lookup', (_, address) => {
        tDns = performance.now();
        if (address) remoteIp = address;
      });
      socket.on('connect', () => {
        tTcp = performance.now();
        if (!remoteIp) remoteIp = socket.remoteAddress ?? null;
      });
      if (isHttps) {
        socket.on('secureConnect', () => {
          tTls = performance.now();
          if (socket instanceof tls.TLSSocket) {
            tlsProtocol = socket.getProtocol();
          }
        });
      }
    });

    request.on('timeout', () => {
      request.destroy();
      finish({
        url: parsed.toString(),
        method: req.method || 'GET',
        ok: false,
        statusCode: null,
        statusText: 'Timeout',
        remoteIp,
        httpVersion: null,
        tlsProtocol,
        sizeBytes: 0,
        securityGrade: null,
        securityChecks: [],
        timings: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: 0, transferMs: 0, totalMs: 8000 },
        headers: {},
        bodyPreview: '',
        error: 'Request timed out after 8000ms',
      });
    });

    request.on('error', (err) => {
      finish({
        url: parsed.toString(),
        method: req.method || 'GET',
        ok: false,
        statusCode: null,
        statusText: 'Error',
        remoteIp,
        httpVersion: null,
        tlsProtocol,
        sizeBytes: 0,
        securityGrade: null,
        securityChecks: [],
        timings: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: 0, transferMs: 0, totalMs: 0 },
        headers: {},
        bodyPreview: '',
        error: err.message,
      });
    });

    request.end();
  });
}

// ---------------- Windows Wi-Fi Signal & Channel Analyzer ----------------
function channelToBand(ch: number): '2.4 GHz' | '5 GHz' | '6 GHz' | 'Unknown' {
  if (ch >= 1 && ch <= 14) return '2.4 GHz';
  if (ch >= 32 && ch <= 177) return '5 GHz';
  if (ch > 177) return '6 GHz';
  return 'Unknown';
}

export async function scanWifiNetworks(): Promise<WifiScanSnapshot> {
  try {
    const [ifacesRes, networksRes] = await Promise.all([
      execFileAsync('netsh', ['wlan', 'show', 'interfaces'], { windowsHide: true, timeout: 4000 }).catch(
        (e) => ({ stdout: (e as { stdout?: string }).stdout ?? '' })
      ),
      execFileAsync('netsh', ['wlan', 'show', 'networks', 'mode=bssid'], {
        windowsHide: true,
        timeout: 4500,
      }).catch((e) => ({ stdout: (e as { stdout?: string }).stdout ?? '' })),
    ]);

    const ifaceText = ifacesRes.stdout || '';
    const netText = networksRes.stdout || '';

    if (
      /no wireless interface/i.test(ifaceText) ||
      /wlansvc.*not running/i.test(ifaceText) ||
      (!ifaceText.trim() && !netText.trim())
    ) {
      return {
        available: false,
        message: ifaceText.trim() || 'No wireless adapter detected on this system.',
        activeInterface: null,
        networks: [],
        scannedAt: Date.now(),
      };
    }

    // Parse active Wi-Fi interface
    const getField = (txt: string, key: string) => {
      const m = txt.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, 'im'));
      return m?.[1]?.trim();
    };

    const name = getField(ifaceText, 'Name') ?? 'Wi-Fi';
    const state = getField(ifaceText, 'State') ?? 'disconnected';
    const channelStr = getField(ifaceText, 'Channel');
    const channelNum = channelStr ? parseInt(channelStr, 10) : undefined;
    const signalStr = getField(ifaceText, 'Signal');
    const rxStr = getField(ifaceText, 'Receive rate \\(Mbps\\)');
    const txStr = getField(ifaceText, 'Transmit rate \\(Mbps\\)');

    const activeInterface: WifiInterfaceInfo = {
      name,
      state,
      ssid: getField(ifaceText, 'SSID'),
      bssid: getField(ifaceText, 'BSSID')?.toUpperCase(),
      radioType: getField(ifaceText, 'Radio type'),
      authentication: getField(ifaceText, 'Authentication'),
      cipher: getField(ifaceText, 'Cipher'),
      channel: channelNum,
      band: channelNum ? channelToBand(channelNum) : getField(ifaceText, 'Band'),
      receiveRateMbps: rxStr ? parseFloat(rxStr) : undefined,
      transmitRateMbps: txStr ? parseFloat(txStr) : undefined,
      signalPct: signalStr ? parseInt(signalStr.replace('%', ''), 10) : undefined,
    };

    // Parse nearby networks & BSSIDs
    const networks: WifiNetworkBssid[] = [];
    let currentSsid = '';
    let currentAuth = 'Open';
    let currentBssid: Partial<WifiNetworkBssid> | null = null;

    const flushBssid = () => {
      if (currentBssid && currentBssid.bssid) {
        const ch = currentBssid.channel ?? 0;
        networks.push({
          ssid: currentSsid || '<Hidden SSID>',
          bssid: currentBssid.bssid,
          signalPct: currentBssid.signalPct ?? 0,
          channel: ch,
          band: currentBssid.band ?? channelToBand(ch),
          radioType: currentBssid.radioType ?? '—',
          authentication: currentAuth,
        });
      }
      currentBssid = null;
    };

    for (const rawLine of netText.split(/\r?\n/)) {
      const line = rawLine.trim();
      const ssidMatch = line.match(/^SSID\s+\d+\s*:\s*(.*)$/i);
      if (ssidMatch) {
        flushBssid();
        currentSsid = ssidMatch[1].trim() || '<Hidden SSID>';
        currentAuth = 'Open';
        continue;
      }
      const authMatch = line.match(/^Authentication\s*:\s*(.+)$/i);
      if (authMatch) {
        currentAuth = authMatch[1].trim();
        continue;
      }
      const bssidMatch = line.match(/^BSSID\s+\d+\s*:\s*(.+)$/i);
      if (bssidMatch) {
        flushBssid();
        currentBssid = { bssid: bssidMatch[1].trim().toUpperCase() };
        continue;
      }
      if (!currentBssid) continue;
      const sigMatch = line.match(/^Signal\s*:\s*(\d+)%/i);
      if (sigMatch) currentBssid.signalPct = parseInt(sigMatch[1], 10);
      const radioMatch = line.match(/^Radio type\s*:\s*(.+)$/i);
      if (radioMatch) currentBssid.radioType = radioMatch[1].trim();
      const chMatch = line.match(/^Channel\s*:\s*(\d+)/i);
      if (chMatch) {
        const ch = parseInt(chMatch[1], 10);
        currentBssid.channel = ch;
        currentBssid.band = channelToBand(ch);
      }
    }
    flushBssid();

    networks.sort((a, b) => b.signalPct - a.signalPct);

    return {
      available: true,
      activeInterface,
      networks,
      scannedAt: Date.now(),
    };
  } catch (err) {
    return {
      available: false,
      message: err instanceof Error ? err.message : 'Unable to query wireless interfaces',
      activeInterface: null,
      networks: [],
      scannedAt: Date.now(),
    };
  }
}
