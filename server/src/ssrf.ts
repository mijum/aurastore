import dns from 'node:dns';
import { URL } from 'node:url';

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return true; // Malformed IPv4 is unsafe
  }

  const [a, b] = parts;
  // 0.0.0.0/8 (Current network)
  if (a === 0) return true;
  // 10.0.0.0/8 (Private RFC 1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (Shared Address Space / CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (Link-Local, AWS/GCP metadata)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (Private RFC 1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF Protocol Assignments)
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  // 192.168.0.0/16 (Private RFC 1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Network benchmark testing)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/4 (Multicast)
  if (a >= 224 && a <= 239) return true;
  // 240.0.0.0/4 (Reserved / Future Use)
  if (a >= 240) return true;

  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  // Loopback and unspecified
  if (normalized === '::1' || normalized === '::') return true;
  // IPv4 mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (normalized.startsWith('::ffff:')) {
    const ipv4Part = normalized.slice(7);
    return isPrivateIPv4(ipv4Part);
  }
  // Unique Local Address (fc00::/7)
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  // Link-local (fe80::/10)
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true;
  }
  return false;
}

export async function validateSafeRemoteUrl(rawUrl: string): Promise<{ safe: boolean; reason?: string; url?: URL }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: 'Invalid URL format' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { safe: false, reason: 'Only HTTP and HTTPS protocols are permitted' };
  }

  const hostname = parsed.hostname.toLowerCase();

  // Common loopback/metadata hostnames
  const forbiddenHostnames = ['localhost', 'metadata.google.internal', 'instance-data'];
  if (forbiddenHostnames.includes(hostname) || hostname.endsWith('.localhost') || hostname.endsWith('.local')) {
    return { safe: false, reason: 'Direct access to local or internal hostnames is prohibited' };
  }

  // If hostname is directly an IP literal
  if (isPrivateIPv4(hostname) || isPrivateIPv6(hostname)) {
    return { safe: false, reason: 'Direct access to private or loopback IP ranges is prohibited' };
  }

  // Resolve hostname via DNS
  try {
    const records = await dns.promises.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { safe: false, reason: 'Hostname could not be resolved via DNS' };
    }

    for (const record of records) {
      if (record.family === 4 && isPrivateIPv4(record.address)) {
        return { safe: false, reason: `Resolved IP (${record.address}) belongs to a private or restricted network` };
      }
      if (record.family === 6 && isPrivateIPv6(record.address)) {
        return { safe: false, reason: `Resolved IPv6 (${record.address}) belongs to a private or restricted network` };
      }
    }
  } catch (err) {
    return { safe: false, reason: 'DNS resolution failure' };
  }

  return { safe: true, url: parsed };
}
