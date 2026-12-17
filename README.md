# NetPulse

A minimal, keyboard-first desktop network telemetry & diagnostics utility built with **Electron + React + TypeScript + Tailwind CSS**.

## Instruments (`Ctrl+1` – `Ctrl+0`)

1. **LAN IP Scanner (`Ctrl+1`)** — Concurrent ICMP + TCP + ARP discovery with offline IEEE OUI vendor lookup, mDNS, SSDP/UPnP, NetBIOS (`UDP 137`), **16×16 `/24` Heatmap**, clickable **LAN Services**, persistent device nicknames, `NEW` badges, CSV/JSON/MD export, and Wake-on-LAN.
2. **Speedtest & Bufferbloat (`Ctrl+2`)** — Multi-stream Cloudflare Edge throughput benchmark (`Quick`, `Standard`, `Extended`) with radial arc gauge, loaded-latency Bufferbloat grading (`A+`–`D`), and optional **Scheduled Speedtest** (`1h` / `6h` / `12h`).
3. **Watchlist & 24h Outage Log (`Ctrl+3`)** — Pin LAN/WAN/SSL targets for background monitoring with native Windows toast notifications, uptime %, SSL expiry warnings, and a 24h WAN availability strip.
4. **Port Scanner & Echo Listener (`Ctrl+4`)** — Fast concurrent TCP port/range scanner with service presets and banner grab, plus a local **HTTP/TCP Echo Listener** for firewall and webhook testing.
5. **DNS & DoH Inspector (`Ctrl+5`)** — Queries UDP and encrypted **DNS-over-HTTPS (DoH)** resolvers across `A`, `AAAA`, `MX`, `TXT`, `CNAME`, `NS`, and `SOA`, with side-by-side **Propagation Diff** and **OS DNS Leak Check**.
6. **Visual Traceroute & Path MTU (`Ctrl+6`)** — Real-time streaming hop-by-hop latency waterfall with ASN & Geo enrichment and binary-search **Path MTU Discovery**.
7. **SSL & WHOIS Inspector (`Ctrl+7`)** — Live TLS certificate inspection with **Security Grade (`A+`–`F`)**, expiry countdown, cipher, issuer, SHA-256, SANs, and RDAP/WHOIS registration.
8. **HTTP Timing Probe (`Ctrl+8`)** — DNS → TCP → TLS → TTFB → Transfer waterfall breakdown, **Security Header Audit (`A+`–`F`)**, headers, and payload preview.
9. **Wi-Fi Signal & Channel Analyzer (`Ctrl+9`)** — Active wireless adapter telemetry, nearby BSSID signal strength, and channel congestion map (`netsh wlan`).
10. **System Sockets, Traffic & Subnet (`Ctrl+0`)** — Active TCP/UDP sockets mapped to Windows process names & Geo/ASN, live interface RX/TX KB/s, Top Apps summary, and IPv4 CIDR calculator.

## Extras

- **Universal Omni-Bar (`Ctrl+P`)** — Auto-detects CIDRs, `host:port`, URLs, IPs, or domains.
- **One-Click Health Report (`Ctrl+Shift+E`)** — Generates a shareable Markdown/JSON diagnostic bundle (WAN/Gateway Ping, DNS, Path MTU, Route Hops, 24h Drops).
- **System Tray, Theme & Auto-Update** — Background 10s tray health dot, Light/Dark mode toggle, persistent window bounds, and `electron-updater` GitHub Releases support.

## Development & Packaging

```bash
npm install
npm run dev       # Vite + Electron hot reload
npm start         # Production build + launch Electron
npm run dist:win  # Build Windows Portable .exe, NSIS Installer, and ZIP
```

## Screenshots

<!-- Add: main window, IP scanner results, live speed graph -->

## Features

- IP scanner for local network discovery
- Speed test with live throughput graph
- Minimal, precision-focused telemetry UI
