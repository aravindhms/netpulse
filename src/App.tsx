import { useCallback, useEffect, useState } from 'react';
import { TelemetryBar } from './components/TelemetryBar';
import { SideRail } from './components/SideRail';
import { IpScannerView } from './components/IpScannerView';
import { SpeedtestView } from './components/SpeedtestView';
import { WatchlistView } from './components/WatchlistView';
import { PortScannerView } from './components/PortScannerView';
import { DnsLookupView } from './components/DnsLookupView';
import { TracerouteView } from './components/TracerouteView';
import { SslWhoisView } from './components/SslWhoisView';
import { HttpProbeView } from './components/HttpProbeView';
import { WifiAnalyzerView } from './components/WifiAnalyzerView';
import { NetInfoView } from './components/NetInfoView';
import { CommandPalette, type CommandAction } from './components/CommandPalette';
import { HealthReportModal } from './components/HealthReportModal';
import type {
  MonitorSnapshot,
  NetworkSummary,
  ScheduledSpeedInterval,
  ScannedHost,
  ThemeMode,
  ToolId,
  UpdateStatusEvent,
} from './types/network';

const TOOL_ORDER: ToolId[] = [
  'ip-scanner',
  'speedtest',
  'watchlist',
  'port-scanner',
  'dns-lookup',
  'traceroute',
  'ssl-whois',
  'http-probe',
  'wifi-analyzer',
  'net-info',
];

export default function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('ip-scanner');
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [minimizeToTray, setMinimizeToTray] = useState(true);
  const [scheduledSpeedMinutes, setScheduledSpeedMinutes] = useState<ScheduledSpeedInterval>(0);
  const [summary, setSummary] = useState<NetworkSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [livePingMs, setLivePingMs] = useState<number | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [speedTrigger, setSpeedTrigger] = useState(0);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatusEvent>({ status: 'idle' });
  const [monitorSnapshot, setMonitorSnapshot] = useState<MonitorSnapshot>({
    watchlist: [],
    events: [],
    outageHistory: [],
    speedHistory: [],
  });

  const [injectedCidr, setInjectedCidr] = useState<string | null>(null);
  const [injectedPortTarget, setInjectedPortTarget] = useState<string | null>(null);
  const [injectedDnsDomain, setInjectedDnsDomain] = useState<string | null>(null);
  const [injectedTraceTarget, setInjectedTraceTarget] = useState<string | null>(null);
  const [injectedSslTarget, setInjectedSslTarget] = useState<string | null>(null);
  const [injectedHttpUrl, setInjectedHttpUrl] = useState<string | null>(null);

  const [runningMap, setRunningMap] = useState<Partial<Record<ToolId, boolean>>>({});

  const refreshSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const data = await window.netpulse.getNetworkSummary();
      setSummary(data);
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  const refreshMonitor = useCallback(async () => {
    const snap = await window.netpulse.getMonitorSnapshot();
    setMonitorSnapshot(snap);
  }, []);

  useEffect(() => {
    refreshSummary();
    refreshMonitor();

    window.netpulse.getSettings().then((s) => {
      setTheme(s.theme);
      setMinimizeToTray(s.minimizeToTray);
      setScheduledSpeedMinutes(s.scheduledSpeedMinutes ?? 0);
      if (TOOL_ORDER.includes(s.lastTool)) {
        setActiveTool(s.lastTool);
      }
    });

    const unsubNav = window.netpulse.onNavigateTool((tool) => setActiveTool(tool));
    const unsubSpeed = window.netpulse.onTriggerSpeedtest(() => {
      setActiveTool('speedtest');
      setSpeedTrigger((c) => c + 1);
    });
    const unsubPing = window.netpulse.onLiveHealthPing((ms) => setLivePingMs(ms));
    const unsubMon = window.netpulse.onMonitorSnapshot((snap) => setMonitorSnapshot(snap));
    const unsubUpd = window.netpulse.onUpdateStatus((ev) => setUpdateStatus(ev));

    return () => {
      unsubNav();
      unsubSpeed();
      unsubPing();
      unsubMon();
      unsubUpd();
    };
  }, [refreshSummary, refreshMonitor]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') root.classList.add('light');
    else root.classList.remove('light');
  }, [theme]);

  const selectTool = useCallback((tool: ToolId) => {
    setActiveTool(tool);
    window.netpulse.updateSettings({ lastTool: tool }).catch(() => {});
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      window.netpulse.updateSettings({ theme: next }).catch(() => {});
      return next;
    });
  }, []);

  const toggleTray = useCallback(() => {
    setMinimizeToTray((prev) => {
      const next = !prev;
      window.netpulse.updateSettings({ minimizeToTray: next }).catch(() => {});
      return next;
    });
  }, []);

  const changeSchedule = useCallback((minutes: ScheduledSpeedInterval) => {
    setScheduledSpeedMinutes(minutes);
    window.netpulse.updateSettings({ scheduledSpeedMinutes: minutes }).catch(() => {});
  }, []);

  // Global keyboard shortcuts Ctrl+1..0, Ctrl+P, Ctrl+Shift+E
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setHealthOpen(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setCommandOpen((o) => !o);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].includes(e.key)) {
        e.preventDefault();
        const idx = e.key === '0' ? 9 : Number(e.key) - 1;
        if (TOOL_ORDER[idx]) selectTool(TOOL_ORDER[idx]);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [selectTool]);

  const handleCommandExecute = useCallback(
    (action: CommandAction) => {
      if (action.special === 'health-report') {
        setHealthOpen(true);
        return;
      }
      if (!action.tool) return;
      selectTool(action.tool);
      if (!action.payload) return;
      if (action.tool === 'ip-scanner') setInjectedCidr(action.payload);
      else if (action.tool === 'port-scanner') setInjectedPortTarget(action.payload);
      else if (action.tool === 'dns-lookup') setInjectedDnsDomain(action.payload);
      else if (action.tool === 'traceroute') setInjectedTraceTarget(action.payload);
      else if (action.tool === 'ssl-whois') setInjectedSslTarget(action.payload);
      else if (action.tool === 'http-probe') setInjectedHttpUrl(action.payload);
      else if (action.tool === 'watchlist') {
        window.netpulse.addWatchTarget({
          label: action.payload,
          host: action.payload,
          kind: 'lan',
        });
      }
    },
    [selectTool]
  );

  const handlePinWatchFromScan = useCallback((host: ScannedHost) => {
    window.netpulse.addWatchTarget({
      label: host.hostname !== '—' ? host.hostname : host.vendor !== 'Unknown Vendor' ? `${host.vendor} (${host.ip})` : host.ip,
      host: host.ip,
      kind: 'lan',
    });
  }, []);

  const setToolRunning = useCallback((tool: ToolId, running: boolean) => {
    setRunningMap((prev) => (prev[tool] === running ? prev : { ...prev, [tool]: running }));
  }, []);

  const handleSetScanRunning = useCallback((r: boolean) => setToolRunning('ip-scanner', r), [setToolRunning]);
  const handleSetSpeedRunning = useCallback((r: boolean) => setToolRunning('speedtest', r), [setToolRunning]);
  const handleSetPortsRunning = useCallback((r: boolean) => setToolRunning('port-scanner', r), [setToolRunning]);
  const handleSetTraceRunning = useCallback((r: boolean) => setToolRunning('traceroute', r), [setToolRunning]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#07090D] text-[#E6EDF3] overflow-hidden border border-white/[0.08]">
      <TelemetryBar
        summary={summary}
        loading={loadingSummary}
        onRefresh={refreshSummary}
        livePingMs={livePingMs}
        theme={theme}
        onToggleTheme={toggleTheme}
        minimizeToTray={minimizeToTray}
        onToggleTray={toggleTray}
        onOpenCommand={() => setCommandOpen(true)}
        onOpenHealthReport={() => setHealthOpen(true)}
        updateStatus={updateStatus}
        onCheckOrInstallUpdate={() => {
          if (updateStatus.status === 'downloaded') window.netpulse.installDownloadedUpdate();
          else window.netpulse.checkForUpdates();
        }}
      />

      <div className="flex-1 min-h-0 flex">
        <SideRail
          activeTool={activeTool}
          onSelect={selectTool}
          activeIndicators={runningMap}
        />

        <main className="flex-1 min-w-0 telemetry-grid-bg p-5 overflow-hidden">
          <div className={activeTool === 'ip-scanner' ? 'h-full' : 'hidden'}>
            <IpScannerView
              isActive={activeTool === 'ip-scanner'}
              summary={summary}
              injectedCidr={injectedCidr}
              onConsumeInjectedCidr={() => setInjectedCidr(null)}
              onPinWatch={handlePinWatchFromScan}
              onSendToPorts={(ip) => {
                setInjectedPortTarget(ip);
                selectTool('port-scanner');
              }}
              onSendToTrace={(ip) => {
                setInjectedTraceTarget(ip);
                selectTool('traceroute');
              }}
              onRunningChange={handleSetScanRunning}
            />
          </div>

          <div className={activeTool === 'speedtest' ? 'h-full' : 'hidden'}>
            <SpeedtestView
              triggerCounter={speedTrigger}
              scheduledMinutes={scheduledSpeedMinutes}
              onChangeSchedule={changeSchedule}
              history={monitorSnapshot.speedHistory}
              onRunningChange={handleSetSpeedRunning}
            />
          </div>

          <div className={activeTool === 'watchlist' ? 'h-full' : 'hidden'}>
            <WatchlistView
              isActive={activeTool === 'watchlist'}
              snapshot={monitorSnapshot}
              onRefreshSnapshot={refreshMonitor}
              onOpenHealthReport={() => setHealthOpen(true)}
            />
          </div>

          <div className={activeTool === 'port-scanner' ? 'h-full' : 'hidden'}>
            <PortScannerView
              isActive={activeTool === 'port-scanner'}
              injectedTarget={injectedPortTarget}
              onConsumeInjectedTarget={() => setInjectedPortTarget(null)}
              onRunningChange={handleSetPortsRunning}
            />
          </div>

          <div className={activeTool === 'dns-lookup' ? 'h-full' : 'hidden'}>
            <DnsLookupView
              isActive={activeTool === 'dns-lookup'}
              injectedDomain={injectedDnsDomain}
              onConsumeInjectedDomain={() => setInjectedDnsDomain(null)}
            />
          </div>

          <div className={activeTool === 'traceroute' ? 'h-full' : 'hidden'}>
            <TracerouteView
              isActive={activeTool === 'traceroute'}
              injectedTarget={injectedTraceTarget}
              onConsumeInjectedTarget={() => setInjectedTraceTarget(null)}
              onRunningChange={handleSetTraceRunning}
            />
          </div>

          <div className={activeTool === 'ssl-whois' ? 'h-full' : 'hidden'}>
            <SslWhoisView
              isActive={activeTool === 'ssl-whois'}
              injectedTarget={injectedSslTarget}
              onConsumeInjectedTarget={() => setInjectedSslTarget(null)}
            />
          </div>

          <div className={activeTool === 'http-probe' ? 'h-full' : 'hidden'}>
            <HttpProbeView
              isActive={activeTool === 'http-probe'}
              injectedUrl={injectedHttpUrl}
              onConsumeInjectedUrl={() => setInjectedHttpUrl(null)}
            />
          </div>

          <div className={activeTool === 'wifi-analyzer' ? 'h-full' : 'hidden'}>
            <WifiAnalyzerView isActive={activeTool === 'wifi-analyzer'} />
          </div>

          <div className={activeTool === 'net-info' ? 'h-full' : 'hidden'}>
            <NetInfoView isActive={activeTool === 'net-info'} />
          </div>
        </main>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onExecute={handleCommandExecute}
      />

      <HealthReportModal
        open={healthOpen}
        onClose={() => setHealthOpen(false)}
      />
    </div>
  );
}
