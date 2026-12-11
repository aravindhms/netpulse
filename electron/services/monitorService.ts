import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { Notification } from 'electron';
import type {
  HealthReportBundle,
  MonitorSnapshot,
  OutageLogSample,
  ScheduledSpeedLogEntry,
  WatchlistTarget,
} from '../../src/types/network';
import {
  discoverPathMtu,
  dnsLookup,
  getNetworkSummary,
  pingSingle,
  startSpeedtest,
  startTraceroute,
} from './networkService';

const MAX_OUTAGE_AGE_MS = 24 * 60 * 60 * 1000;

let historyFile = '';
let snapshot: MonitorSnapshot = {
  watchlist: [
    {
      id: 'default-cf',
      label: 'Cloudflare Edge',
      host: '1.1.1.1',
      kind: 'wan',
      notifyOnChange: true,
      lastAlive: null,
      lastLatencyMs: null,
      lastChecked: null,
      totalChecks: 0,
      upChecks: 0,
    },
  ],
  events: [],
  outageHistory: [],
  speedHistory: [],
};

let emitSnapshotCb: ((snap: MonitorSnapshot) => void) | null = null;
let watchTimer: NodeJS.Timeout | null = null;
let outageTimer: NodeJS.Timeout | null = null;
let speedScheduleTimer: NodeJS.Timeout | null = null;

function saveHistory() {
  if (!historyFile) return;
  try {
    fs.writeFileSync(historyFile, JSON.stringify(snapshot, null, 2));
  } catch {
    // ignore disk errors
  }
}

function notifyDesktop(title: string, body: string) {
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  } catch {
    // ignore notification errors
  }
}

async function checkSslExpiryDays(host: string): Promise<number | null> {
  return new Promise((resolve) => {
    const cleanHost = host.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
    const socket = tls.connect(
      {
        host: cleanHost,
        port: 443,
        servername: net.isIP(cleanHost) ? undefined : cleanHost,
        rejectUnauthorized: false,
      },
      () => {
        const cert = socket.getPeerCertificate(false);
        socket.end();
        const exp = Date.parse(cert.valid_to ?? '');
        resolve(Number.isNaN(exp) ? null : Math.round((exp - Date.now()) / (1000 * 60 * 60 * 24)));
      }
    );
    socket.setTimeout(3500, () => {
      socket.destroy();
      resolve(null);
    });
    socket.on('error', () => resolve(null));
  });
}

export function initMonitorService(
  userDataDir: string,
  onSnapshot: (snap: MonitorSnapshot) => void
) {
  historyFile = path.join(userDataDir, 'netpulse-history.json');
  emitSnapshotCb = onSnapshot;

  try {
    if (fs.existsSync(historyFile)) {
      const parsed = JSON.parse(fs.readFileSync(historyFile, 'utf8')) as Partial<MonitorSnapshot>;
      snapshot = {
        watchlist: parsed.watchlist?.length ? parsed.watchlist : snapshot.watchlist,
        events: parsed.events ?? [],
        outageHistory: (parsed.outageHistory ?? []).filter(
          (s) => Date.now() - s.timestamp <= MAX_OUTAGE_AGE_MS
        ),
        speedHistory: parsed.speedHistory ?? [],
      };
    }
  } catch {
    // keep default snapshot
  }

  if (watchTimer) clearInterval(watchTimer);
  if (outageTimer) clearInterval(outageTimer);

  watchTimer = setInterval(() => {
    runWatchlistNow().catch(() => {});
  }, 20000);

  outageTimer = setInterval(() => {
    recordOutageSample().catch(() => {});
  }, 30000);

  // Initial seed run
  setTimeout(() => {
    runWatchlistNow().catch(() => {});
    recordOutageSample().catch(() => {});
  }, 2500);
}

export function getMonitorSnapshot(): MonitorSnapshot {
  return snapshot;
}

export function addWatchTarget(input: {
  label: string;
  host: string;
  kind: 'lan' | 'wan' | 'ssl';
}): MonitorSnapshot {
  const cleanHost = input.host.trim();
  if (!cleanHost) return snapshot;
  const exists = snapshot.watchlist.some(
    (w) => w.host.toLowerCase() === cleanHost.toLowerCase() && w.kind === input.kind
  );
  if (!exists) {
    const item: WatchlistTarget = {
      id: randomUUID(),
      label: input.label.trim() || cleanHost,
      host: cleanHost,
      kind: input.kind,
      notifyOnChange: true,
      lastAlive: null,
      lastLatencyMs: null,
      sslDaysRemaining: null,
      lastChecked: null,
      totalChecks: 0,
      upChecks: 0,
    };
    snapshot = { ...snapshot, watchlist: [...snapshot.watchlist, item] };
    saveHistory();
    emitSnapshotCb?.(snapshot);
    runWatchlistNow().catch(() => {});
  }
  return snapshot;
}

export function removeWatchTarget(id: string): MonitorSnapshot {
  snapshot = {
    ...snapshot,
    watchlist: snapshot.watchlist.filter((w) => w.id !== id),
  };
  saveHistory();
  emitSnapshotCb?.(snapshot);
  return snapshot;
}

export async function runWatchlistNow(): Promise<MonitorSnapshot> {
  const now = Date.now();
  const nextEvents = [...snapshot.events];

  const updated = await Promise.all(
    snapshot.watchlist.map(async (item) => {
      const probe = await pingSingle(item.host.replace(/^https?:\/\//i, '').split('/')[0], 1000);
      let sslDays = item.sslDaysRemaining;
      if (item.kind === 'ssl' && probe.alive) {
        sslDays = await checkSslExpiryDays(item.host);
      }

      const prevAlive = item.lastAlive;
      if (prevAlive !== null && prevAlive !== probe.alive) {
        const eventType = probe.alive ? 'up' : 'down';
        const message = probe.alive
          ? `${item.label} (${item.host}) is back ONLINE (${probe.latencyMs ?? 0}ms)`
          : `${item.label} (${item.host}) went OFFLINE`;
        nextEvents.unshift({
          id: randomUUID(),
          timestamp: now,
          targetLabel: item.label,
          host: item.host,
          event: eventType,
          message,
        });
        if (item.notifyOnChange) {
          notifyDesktop(`NetPulse Alert: ${item.label}`, message);
        }
      }

      if (
        item.kind === 'ssl' &&
        sslDays !== null &&
        sslDays !== undefined &&
        sslDays < 14 &&
        (item.sslDaysRemaining === null || item.sslDaysRemaining === undefined || item.sslDaysRemaining >= 14)
      ) {
        const message = `SSL certificate for ${item.host} expires in ${sslDays} days`;
        nextEvents.unshift({
          id: randomUUID(),
          timestamp: now,
          targetLabel: item.label,
          host: item.host,
          event: 'ssl-expiring',
          message,
        });
        notifyDesktop('NetPulse SSL Expiry Warning', message);
      }

      return {
        ...item,
        lastAlive: probe.alive,
        lastLatencyMs: probe.latencyMs,
        sslDaysRemaining: sslDays,
        lastChecked: now,
        totalChecks: item.totalChecks + 1,
        upChecks: item.upChecks + (probe.alive ? 1 : 0),
      };
    })
  );

  snapshot = {
    ...snapshot,
    watchlist: updated,
    events: nextEvents.slice(0, 100),
  };
  saveHistory();
  emitSnapshotCb?.(snapshot);
  return snapshot;
}

async function recordOutageSample() {
  const sum = await getNetworkSummary();
  const [gwProbe, wanProbe] = await Promise.all([
    sum.gateway && sum.gateway !== '—'
      ? pingSingle(sum.gateway, 800)
      : Promise.resolve({ host: 'gw', alive: false, latencyMs: null, timestamp: Date.now() }),
    pingSingle('1.1.1.1', 900),
  ]);

  const sample: OutageLogSample = {
    timestamp: Date.now(),
    gatewayMs: gwProbe.latencyMs,
    wanMs: wanProbe.latencyMs,
    online: wanProbe.alive,
  };

  const cutoff = Date.now() - MAX_OUTAGE_AGE_MS;
  snapshot = {
    ...snapshot,
    outageHistory: [...snapshot.outageHistory, sample].filter((s) => s.timestamp >= cutoff),
  };
  saveHistory();
  emitSnapshotCb?.(snapshot);
}

export function recordSpeedHistory(entry: Omit<ScheduledSpeedLogEntry, 'id'>): MonitorSnapshot {
  const full: ScheduledSpeedLogEntry = { id: randomUUID(), ...entry };
  snapshot = {
    ...snapshot,
    speedHistory: [full, ...snapshot.speedHistory].slice(0, 50),
  };
  saveHistory();
  emitSnapshotCb?.(snapshot);
  return snapshot;
}

export function clearOutageHistory(): MonitorSnapshot {
  snapshot = { ...snapshot, outageHistory: [], events: [] };
  saveHistory();
  emitSnapshotCb?.(snapshot);
  return snapshot;
}

export function configureScheduledSpeedtest(minutes: number) {
  if (speedScheduleTimer) {
    clearInterval(speedScheduleTimer);
    speedScheduleTimer = null;
  }
  if (!minutes || minutes <= 0) return;

  speedScheduleTimer = setInterval(() => {
    startSpeedtest('quick', (ev) => {
      if (
        ev.stage === 'complete' &&
        ev.downloadMbps !== null &&
        ev.uploadMbps !== null &&
        ev.pingMs !== null
      ) {
        recordSpeedHistory({
          timestamp: Date.now(),
          source: 'scheduled',
          downloadMbps: ev.downloadMbps,
          uploadMbps: ev.uploadMbps,
          pingMs: ev.pingMs,
          bufferbloatGrade: ev.bufferbloatGrade,
        });
      }
    });
  }, minutes * 60 * 1000);
}

export async function generateHealthReport(): Promise<HealthReportBundle> {
  const summary = await getNetworkSummary();

  const tracePromise = new Promise<HealthReportBundle['topHops']>((resolve) => {
    const hops: HealthReportBundle['topHops'] = [];
    const { traceId } = startTraceroute('1.1.1.1', { resolveHostnames: false, maxHops: 8 }, (ev) => {
      if (ev.hop) {
        const idx = hops.findIndex((h) => h.hop === ev.hop!.hop);
        if (idx >= 0) hops[idx] = ev.hop;
        else hops.push(ev.hop);
      }
      if (ev.done) {
        resolve(hops.sort((a, b) => a.hop - b.hop));
      }
    });
    setTimeout(() => {
      void traceId;
      resolve(hops.sort((a, b) => a.hop - b.hop));
    }, 5500);
  });

  const [gatewayPing, wanPing, dnsCheck, mtu, topHops] = await Promise.all([
    summary.gateway && summary.gateway !== '—'
      ? pingSingle(summary.gateway, 900)
      : Promise.resolve({ host: '—', alive: false, latencyMs: null, timestamp: Date.now() }),
    pingSingle('1.1.1.1', 900),
    dnsLookup('cloudflare.com', 'A', 'system'),
    discoverPathMtu('1.1.1.1'),
    tracePromise,
  ]);

  const recentOutages24h = snapshot.outageHistory.filter((s) => !s.online).length;

  return {
    generatedAt: Date.now(),
    summary,
    gatewayPing,
    wanPing,
    dnsCheck,
    mtu,
    topHops,
    recentOutages24h,
  };
}
