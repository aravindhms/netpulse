# NetPulse

A minimal, keyboard-first desktop network telemetry & diagnostics utility built with **Electron + React + TypeScript + Tailwind CSS**.

## Instruments (`Ctrl+1` – `Ctrl+0`)

1. **LAN IP Scanner (`Ctrl+1`)** — Concurrent ICMP + TCP + ARP subnet discovery with full offline IEEE OUI vendor lookup, mDNS, SSDP/UPnP, NetBIOS (`UDP 137`), persistent device nicknames, `NEW` device badges, CSV/JSON/MD export, and Wake-on-LAN.
2. **Speedtest & Bufferbloat (`Ctrl+2`)** — Multi-stream Cloudflare Edge throughput benchmark (`Quick`, `Standard`, `Extended`) with live radial arc gauge, stability curve, and loaded-latency Bufferbloat grading (`A+`–`D`).
3. **Live Latency Graph (`Ctrl+3`)** — Multi-target ICMP oscilloscope with configurable threshold line, spike counter, optional audio alert, hover crosshair, and packet-loss markers.
4. **Port & Service Scanner (`Ctrl+4`)** — Fast concurrent TCP port/range scanner with service presets and protocol banner capture.
5. **DNS Record Inspector (`Ctrl+5`)** — Queries `A`, `AAAA`, `MX`, `TXT`, `CNAME`, `NS`, and `SOA` records across System, Cloudflare, Google, and Quad9 with side-by-side **Compare All** mode.
6. **Visual Traceroute (`Ctrl+6`)** — Real-time streaming hop-by-hop latency waterfall with ASN & Geo enrichment for public hops.
7. **SSL & WHOIS Inspector (`Ctrl+7`)** — Live TLS certificate inspection (expiry countdown, cipher, issuer, SHA-256, SANs) alongside RDAP / port-43 WHOIS domain registration.
8. **HTTP Timing Probe (`Ctrl+8`)** — DNS → TCP → TLS → TTFB → Transfer waterfall breakdown, headers, and payload preview.
9. **Wi-Fi Signal & Channel Analyzer (`Ctrl+9`)** — Active wireless adapter telemetry, nearby BSSID signal strength, and channel congestion map (`netsh wlan`).
10. **System Sockets & Subnet (`Ctrl+0`)** — Active TCP/UDP sockets mapped to Windows process names & PIDs, adapter inventory, and IPv4 CIDR calculator.

## Extras

- **Universal Omni-Bar (`Ctrl+P`)** — Auto-detects CIDRs, `host:port`, URLs, IPs, or domains.
- **System Tray Health Monitor** — Background 10s connectivity dot (`Online` / `Degraded` / `Offline`), quick actions, and persistent window bounds/theme (`Dark` / `Light`).

## Development & Packaging

```bash
npm install
npm run dev       # Vite + Electron hot reload
npm start         # Production build + launch Electron
npm run dist:win  # Build Windows Portable .exe, NSIS Installer, and ZIP in release/
```
