import dgram from 'node:dgram';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface LanProbeHints {
  hostname?: string;
  friendlyName?: string;
  model?: string;
  openPorts: number[];
  services: string[];
}

// ---------------- TCP Port Peek (wakes ARP & detects device capabilities) ----------------
export async function probeTcpPort(ip: string, port: number, timeoutMs = 260): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (open: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, ip);
  });
}

// ---------------- UDP NetBIOS Name Query (Port 137) ----------------
export async function queryNetBiosName(ip: string, timeoutMs = 350): Promise<string | null> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    let settled = false;

    const finish = (name: string | null) => {
      if (settled) return;
      settled = true;
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve(name);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    // NBNS Node Status Request packet (transaction id 0x1337, wildcard '*')
    const packet = Buffer.from([
      0x13, 0x37, // Transaction ID
      0x00, 0x00, // Flags
      0x00, 0x01, // Questions: 1
      0x00, 0x00, // Answer RRs
      0x00, 0x00, // Authority RRs
      0x00, 0x00, // Additional RRs
      0x20, // Name length (32)
      0x43, 0x4b, // 'CK' ('*' encoded)
      ...Array(30).fill(0x41), // 'A' padding
      0x00, // Terminator
      0x00, 0x21, // Type: NBSTAT
      0x00, 0x01, // Class: IN
    ]);

    socket.on('message', (msg) => {
      clearTimeout(timer);
      try {
        // Answer header starts after 12-byte header + 34-byte question + 2+2+4+2 = 56 bytes
        if (msg.length < 58) return finish(null);
        const numNames = msg[56];
        let offset = 57;
        for (let i = 0; i < numNames && offset + 18 <= msg.length; i++) {
          const rawName = msg.subarray(offset, offset + 15).toString('ascii').trim();
          const suffix = msg[offset + 15];
          const flags = msg.readUInt16BE(offset + 16);
          const isGroup = (flags & 0x8000) !== 0;
          if (!isGroup && (suffix === 0x00 || suffix === 0x20) && rawName) {
            return finish(rawName);
          }
          offset += 18;
        }
      } catch {
        // ignore parse error
      }
      finish(null);
    });

    socket.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });

    socket.send(packet, 137, ip, (err) => {
      if (err) {
        clearTimeout(timer);
        finish(null);
      }
    });
  });
}

// ---------------- DNS Wire Helpers for mDNS ----------------
function encodeDnsName(name: string): Buffer {
  const parts = name.split('.').filter(Boolean);
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const b = Buffer.from(part, 'utf8');
    chunks.push(Buffer.from([b.length]), b);
  }
  chunks.push(Buffer.from([0]));
  return Buffer.concat(chunks);
}

function readDnsName(buf: Buffer, offset: number): { name: string; nextOffset: number } {
  const labels: string[] = [];
  let pos = offset;
  let jumped = false;
  let jumpReturn = offset;
  let safety = 0;

  while (pos < buf.length && safety++ < 64) {
    const len = buf[pos];
    if (len === 0) {
      pos += 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      const ptr = ((len & 0x3f) << 8) | buf[pos + 1];
      if (!jumped) jumpReturn = pos + 2;
      jumped = true;
      pos = ptr;
      continue;
    }
    pos += 1;
    if (pos + len > buf.length) break;
    labels.push(buf.subarray(pos, pos + len).toString('utf8'));
    pos += len;
  }

  return {
    name: labels.join('.'),
    nextOffset: jumped ? jumpReturn : pos,
  };
}

function buildMdnsPtrQuery(names: string[]): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0, 0);
  header.writeUInt16BE(0, 2);
  header.writeUInt16BE(names.length, 4);
  const qChunks: Buffer[] = [header];
  for (const name of names) {
    qChunks.push(encodeDnsName(name));
    const qMeta = Buffer.alloc(4);
    qMeta.writeUInt16BE(12, 0); // PTR
    qMeta.writeUInt16BE(1, 2); // IN
    qChunks.push(qMeta);
  }
  return Buffer.concat(qChunks);
}

export async function discoverMdnsNames(
  ips: string[],
  timeoutMs = 900
): Promise<Map<string, { hostname?: string; serviceLabel?: string }>> {
  const results = new Map<string, { hostname?: string; serviceLabel?: string }>();
  if (ips.length === 0) return results;

  return new Promise((resolve) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

    const done = () => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve(results);
    };

    const timer = setTimeout(done, timeoutMs);

    socket.on('error', () => {
      clearTimeout(timer);
      done();
    });

    socket.on('message', (msg, rinfo) => {
      try {
        if (msg.length < 12) return;
        const qdCount = msg.readUInt16BE(4);
        const anCount = msg.readUInt16BE(6);
        const nsCount = msg.readUInt16BE(8);
        const arCount = msg.readUInt16BE(10);
        let offset = 12;

        for (let i = 0; i < qdCount && offset < msg.length; i++) {
          const q = readDnsName(msg, offset);
          offset = q.nextOffset + 4;
        }

        const totalRRs = anCount + nsCount + arCount;
        const entry = results.get(rinfo.address) ?? {};

        for (let i = 0; i < totalRRs && offset + 10 <= msg.length; i++) {
          const rrName = readDnsName(msg, offset);
          offset = rrName.nextOffset;
          if (offset + 10 > msg.length) break;
          const type = msg.readUInt16BE(offset);
          const rdLength = msg.readUInt16BE(offset + 8);
          offset += 10;
          if (offset + rdLength > msg.length) break;

          if (type === 12) {
            // PTR record
            const target = readDnsName(msg, offset).name;
            if (rrName.name.endsWith('.in-addr.arpa')) {
              // Extract IP from reversed arpa name
              const octets = rrName.name.replace('.in-addr.arpa', '').split('.').reverse();
              if (octets.length === 4) {
                const ptrIp = octets.join('.');
                const ptrEntry = results.get(ptrIp) ?? {};
                ptrEntry.hostname = target;
                results.set(ptrIp, ptrEntry);
              }
            } else if (target.includes('._tcp.local') || target.includes('._udp.local')) {
              const friendly = target.split('._')[0];
              if (friendly && !friendly.startsWith('_')) {
                entry.serviceLabel = entry.serviceLabel ?? friendly;
              }
            }
          } else if (type === 33 && rdLength > 6) {
            // SRV record -> target host
            const srvTarget = readDnsName(msg, offset + 6).name;
            if (srvTarget && srvTarget.endsWith('.local')) {
              entry.hostname = entry.hostname ?? srvTarget;
            }
          } else if (type === 1 && rdLength === 4) {
            // A record
            const aIp = `${msg[offset]}.${msg[offset + 1]}.${msg[offset + 2]}.${msg[offset + 3]}`;
            if (rrName.name.endsWith('.local')) {
              const aEntry = results.get(aIp) ?? {};
              aEntry.hostname = aEntry.hostname ?? rrName.name;
              results.set(aIp, aEntry);
            }
          }

          offset += rdLength;
        }

        if (entry.hostname || entry.serviceLabel) {
          results.set(rinfo.address, entry);
        }
      } catch {
        // ignore malformed mDNS packet
      }
    });

    socket.bind(0, () => {
      try {
        // Query reverse PTRs in batches of 15
        const ptrNames = ips.map((ip) => `${ip.split('.').reverse().join('.')}.in-addr.arpa`);
        for (let i = 0; i < ptrNames.length; i += 15) {
          const pkt = buildMdnsPtrQuery(ptrNames.slice(i, i + 15));
          socket.send(pkt, 5353, '224.0.0.251');
        }
        // Also query common consumer LAN services
        const svcPkt = buildMdnsPtrQuery([
          '_googlecast._tcp.local',
          '_airplay._tcp.local',
          '_companion-link._tcp.local',
          '_workstation._tcp.local',
          '_smb._tcp.local',
          '_http._tcp.local',
          '_ipp._tcp.local',
        ]);
        socket.send(svcPkt, 5353, '224.0.0.251');
      } catch {
        // ignore send errors
      }
    });
  });
}

// ---------------- SSDP / UPnP Discovery ----------------
export async function discoverSsdpDevices(
  timeoutMs = 1000
): Promise<Map<string, { friendlyName?: string; model?: string; manufacturer?: string }>> {
  const results = new Map<
    string,
    { friendlyName?: string; model?: string; manufacturer?: string }
  >();

  const locations = new Map<string, { location: string; server?: string }>();

  await new Promise<void>((resolve) => {
    const socket = dgram.createSocket('udp4');
    const timer = setTimeout(() => {
      try {
        socket.close();
      } catch {
        // ignore
      }
      resolve();
    }, timeoutMs);

    socket.on('error', () => {
      clearTimeout(timer);
      resolve();
    });

    socket.on('message', (msg, rinfo) => {
      const text = msg.toString('utf8');
      const locMatch = text.match(/^LOCATION:\s*(.+)$/im);
      const srvMatch = text.match(/^SERVER:\s*(.+)$/im);
      if (locMatch && !locations.has(rinfo.address)) {
        locations.set(rinfo.address, {
          location: locMatch[1].trim(),
          server: srvMatch?.[1]?.trim(),
        });
      }
    });

    const msearch =
      'M-SEARCH * HTTP/1.1\r\n' +
      'HOST: 239.255.255.250:1900\r\n' +
      'MAN: "ssdp:discover"\r\n' +
      'MX: 1\r\n' +
      'ST: ssdp:all\r\n\r\n';

    socket.bind(0, () => {
      socket.send(msearch, 1900, '239.255.255.250');
    });
  });

  await Promise.all(
    Array.from(locations.entries()).map(async ([ip, info]) => {
      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 700);
        const res = await fetch(info.location, { signal: controller.signal });
        clearTimeout(t);
        const xml = await res.text();
        const decodeXml = (s?: string) =>
          s
            ?.replace(/&apos;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .trim();
        const friendlyName = decodeXml(
          xml.match(/<friendlyName>([^<]+)<\/friendlyName>/i)?.[1]
        );
        const model = decodeXml(xml.match(/<modelName>([^<]+)<\/modelName>/i)?.[1]);
        const manufacturer = decodeXml(
          xml.match(/<manufacturer>([^<]+)<\/manufacturer>/i)?.[1]
        );
        results.set(ip, { friendlyName, model, manufacturer });
      } catch {
        if (info.server) {
          results.set(ip, { model: info.server });
        }
      }
    })
  );

  return results;
}

// ---------------- HTTP Banner / Title Peek ----------------
export async function peekHttpDeviceInfo(
  ip: string,
  port = 80
): Promise<{ title?: string; server?: string } | null> {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 550);
    const proto = port === 443 ? 'https' : 'http';
    const res = await fetch(`${proto}://${ip}:${port}/`, {
      signal: controller.signal,
      redirect: 'follow',
    });
    clearTimeout(t);
    const server = res.headers.get('server') ?? undefined;
    const html = await res.text();
    const rawTitle = html.match(/<title[^>]*>([^<]{1,80})<\/title>/i)?.[1]?.trim();
    const title = rawTitle ? rawTitle.replace(/\s+/g, ' ') : undefined;
    if (!title && !server) return null;
    return { title, server };
  } catch {
    return null;
  }
}

// ---------------- Windows `ping -a` LLMNR / mDNS / NetBIOS fallback ----------------
export async function windowsPingResolve(ip: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('ping', ['-a', '-n', '1', '-w', '250', ip], {
      windowsHide: true,
      timeout: 1100,
    });
    const m = stdout.match(/^Pinging\s+([^\s\[]+)\s+\[/im);
    if (m && m[1] && m[1] !== ip) {
      return m[1].trim();
    }
    return null;
  } catch {
    return null;
  }
}

export function inferDeviceType(params: {
  isSelf: boolean;
  isGateway: boolean;
  vendor: string;
  hostname: string;
  friendlyName?: string;
  openPorts: number[];
}): string {
  const { isSelf, isGateway, vendor, hostname, friendlyName, openPorts } = params;
  if (isSelf) return 'This PC';
  if (isGateway) return 'Router / Gateway';

  const text = `${vendor} ${hostname} ${friendlyName ?? ''}`.toLowerCase();

  if (openPorts.includes(62078) || text.includes('iphone') || text.includes('ipad')) {
    return 'Apple Mobile';
  }
  if (text.includes('macbook') || text.includes('imac') || text.includes('apple')) {
    return 'Apple Device';
  }
  if (
    openPorts.includes(8008) ||
    openPorts.includes(8009) ||
    text.includes('cast') ||
    text.includes('bravia') ||
    text.includes('webos') ||
    text.includes('tizen') ||
    text.includes('fn-link') ||
    text.includes('roku') ||
    text.includes('tv')
  ) {
    return 'Smart TV / Media';
  }
  if (text.includes('android') || text.includes('galaxy') || text.includes('pixel') || text.includes('xiaomi') || text.includes('oppo') || text.includes('vivo') || text.includes('samsung')) {
    return 'Phone / Tablet';
  }
  if (openPorts.includes(9100) || openPorts.includes(631) || text.includes('printer') || text.includes('brother') || text.includes('epson') || text.includes('canon')) {
    return 'Printer';
  }
  if (text.includes('synology') || text.includes('qnap') || openPorts.includes(445) && openPorts.includes(22)) {
    return 'NAS / Server';
  }
  if (text.includes('tp-link') || text.includes('d-link') || text.includes('netgear') || text.includes('ubiquiti') || text.includes('asus')) {
    return 'Network / AP';
  }
  if (text.includes('espressif') || text.includes('tuya') || text.includes('hue')) {
    return 'IoT Device';
  }
  if (openPorts.includes(445) || openPorts.includes(3389) || text.includes('desktop') || text.includes('laptop') || text.includes('pc')) {
    return 'Windows / PC';
  }
  if (openPorts.includes(22)) {
    return 'Linux / SSH Host';
  }
  if (text.includes('private / randomized')) {
    return 'Mobile (Private MAC)';
  }
  return 'Network Host';
}
