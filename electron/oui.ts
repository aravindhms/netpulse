import ouiData from 'oui-data';

const db = ouiData as Record<string, string>;

const CLEAN_SHORT_NAMES: Array<[RegExp, string]> = [
  [/TP-Link/i, 'TP-Link'],
  [/D-Link/i, 'D-Link'],
  [/ASRock/i, 'ASRock'],
  [/ASUSTeK/i, 'ASUS'],
  [/Apple,\s*Inc/i, 'Apple'],
  [/Samsung Electronics/i, 'Samsung'],
  [/Intel Corporate/i, 'Intel'],
  [/Microsoft Corporation/i, 'Microsoft'],
  [/Google,\s*Inc/i, 'Google'],
  [/Xiaomi/i, 'Xiaomi'],
  [/Realme|OnePlus|OPPO/i, 'OPPO / OnePlus / Realme'],
  [/vivo Mobile/i, 'vivo'],
  [/HUAWEI/i, 'Huawei'],
  [/Espressif/i, 'Espressif (ESP IoT)'],
  [/Raspberry Pi/i, 'Raspberry Pi'],
  [/Realtek/i, 'Realtek'],
  [/Dell Inc/i, 'Dell'],
  [/Hewlett Packard|HP Inc/i, 'HP'],
  [/Lenovo/i, 'Lenovo'],
  [/Ubiquiti/i, 'Ubiquiti'],
  [/NETGEAR/i, 'Netgear'],
  [/Synology/i, 'Synology'],
  [/Amazon Technologies/i, 'Amazon'],
  [/Sony/i, 'Sony'],
  [/LG Electronics/i, 'LG'],
  [/FN-LINK/i, 'FN-Link (Smart TV / IoT Wi-Fi)'],
  [/AzureWave/i, 'AzureWave'],
  [/Liteon/i, 'Lite-On'],
  [/Hon Hai|Foxconn/i, 'Foxconn'],
  [/Murata/i, 'Murata'],
  [/MediaTek/i, 'MediaTek'],
  [/Qualcomm/i, 'Qualcomm'],
  [/Broadcom/i, 'Broadcom'],
  [/Tuya Smart/i, 'Tuya Smart IoT'],
  [/Cisco/i, 'Cisco'],
  [/VMware/i, 'VMware'],
  [/PCS Systemtechnik/i, 'VirtualBox'],
  [/QEMU/i, 'QEMU / KVM'],
];

export function formatVendorName(rawLine: string): string {
  const firstLine = rawLine.split(/\r?\n/)[0].trim();
  for (const [pattern, short] of CLEAN_SHORT_NAMES) {
    if (pattern.test(firstLine)) return short;
  }
  return firstLine
    .replace(/,?\s*(Co\.,?\s*Ltd\.?|Inc\.?|Corporation|Corp\.?|Limited|Ltd\.?|Systems|International|GmbH)$/i, '')
    .trim();
}

export function isRandomizedMac(mac: string): boolean {
  const normalized = mac.trim().toUpperCase().replace(/-/g, ':');
  const secondChar = normalized[1];
  return secondChar === '2' || secondChar === '6' || secondChar === 'A' || secondChar === 'E';
}

export function lookupMacVendor(mac: string): string {
  if (!mac || mac === '—') return '—';
  const hex = mac.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
  if (hex.length < 6) return 'Unknown Vendor';

  const prefix6 = hex.slice(0, 6);
  const entry = db[prefix6];
  if (entry) {
    return formatVendorName(entry);
  }

  if (isRandomizedMac(mac)) {
    return 'Private / Randomized MAC';
  }
  return 'Unknown Vendor';
}
