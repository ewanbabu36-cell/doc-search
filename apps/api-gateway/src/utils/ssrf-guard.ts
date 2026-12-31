import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError, ErrorCode } from '@docsearch/shared-core';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
  '169.254.169.254'
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8 ("this" network)
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud IMDS
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = ip.indexOf('%');
  const cleanIp = zoneIdx >= 0 ? ip.slice(0, zoneIdx) : ip;

  const ipVersion = net.isIP(cleanIp);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(cleanIp);
  }
  if (ipVersion === 6) {
    if (cleanIp === '::' || cleanIp === '::1') return true;
    if (cleanIp.startsWith('::ffff:')) {
      const mappedV4 = cleanIp.slice('::ffff:'.length);
      if (net.isIP(mappedV4) === 4) return isPrivateOrReservedIpv4(mappedV4);
    }
    if (cleanIp.startsWith('fc') || cleanIp.startsWith('fd')) return true; // ULA fc00::/7
    if (cleanIp.startsWith('fe8') || cleanIp.startsWith('fe9') || cleanIp.startsWith('fea') || cleanIp.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (cleanIp.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

/**
 * Validates that an admin-configured external webhook / callback URL cannot target
 * loopback, RFC1918 private networks, cloud metadata services, or non-HTTP schemes.
 * Also resolves DNS records to mitigate DNS-rebinding SSRF before calling fetch().
 */
export async function assertSafeOutboundUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new AppError({
      message: 'SSRF Protection: Invalid target URL syntax.',
      code: ErrorCode.VALIDATION_ERROR,
      statusCode: 400
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError({
      message: 'SSRF Protection: Only http and https protocols are permitted.',
      code: ErrorCode.FORBIDDEN,
      statusCode: 403
    });
  }

  if (parsed.username || parsed.password) {
    throw new AppError({
      message: 'SSRF Protection: Embedded URL credentials are forbidden.',
      code: ErrorCode.FORBIDDEN,
      statusCode: 403
    });
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new AppError({
      message: 'SSRF Protection: Targeting loopback, metadata, or internal hostnames is forbidden.',
      code: ErrorCode.FORBIDDEN,
      statusCode: 403
    });
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new AppError({
        message: 'SSRF Protection: Targeting private, loopback, or link-local IP addresses is forbidden.',
        code: ErrorCode.FORBIDDEN,
        statusCode: 403
      });
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    if (!records || records.length === 0) {
      throw new AppError({
        message: 'SSRF Protection: Target hostname could not be resolved.',
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400
      });
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new AppError({
          message: 'SSRF Protection: Resolved IP lies within a blocked private or metadata range.',
          code: ErrorCode.FORBIDDEN,
          statusCode: 403
        });
      }
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError({
      message: 'SSRF Protection: Hostname DNS resolution failed.',
      code: ErrorCode.BAD_REQUEST,
      statusCode: 400
    });
  }

  return parsed;
}

/**
 * Restricts Local Hardware Agent (LHA) bridge probes strictly to loopback port 18080
 * (or explicitly configured HARDWARE_AGENT_ALLOWED_ORIGINS), preventing arbitrary SSRF.
 */
export function assertSafeLocalHardwareAgentUrl(rawUrl: string | undefined): string {
  const candidate = (rawUrl || 'http://127.0.0.1:18080').trim();
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new AppError({
      message: 'SSRF Protection: Invalid hardware agent URL.',
      code: ErrorCode.VALIDATION_ERROR,
      statusCode: 400
    });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError({
      message: 'SSRF Protection: Invalid hardware agent protocol.',
      code: ErrorCode.FORBIDDEN,
      statusCode: 403
    });
  }

  const extraAllowed = (process.env['HARDWARE_AGENT_ALLOWED_ORIGINS'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const normalizedOrigin = parsed.origin.toLowerCase();
  const allowedDefaults = new Set([
    'http://127.0.0.1:18080',
    'http://localhost:18080',
    ...extraAllowed.map((o) => o.toLowerCase())
  ]);

  if (!allowedDefaults.has(normalizedOrigin)) {
    throw new AppError({
      message: 'SSRF Protection: Hardware agentUrl must point to an approved Local Hardware Agent origin (e.g. http://127.0.0.1:18080).',
      code: ErrorCode.FORBIDDEN,
      statusCode: 403
    });
  }

  return normalizedOrigin;
}
