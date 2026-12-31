import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Encodes raw bytes into RFC 4648 Base32 (no padding) for authenticator apps.
 */
export function encodeBase32(buffer: Buffer): string {
  let bits = '';
  for (const byte of buffer) {
    bits += byte.toString(2).padStart(8, '0');
  }
  let output = '';
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, '0');
    output += BASE32_ALPHABET[parseInt(chunk, 2)]!;
  }
  return output;
}

/**
 * Decodes an RFC 4648 Base32 string into raw bytes.
 * Returns null if the input contains invalid characters or is empty.
 */
export function decodeBase32(base32Secret: string): Buffer | null {
  const cleaned = String(base32Secret || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  if (!cleaned) return null;

  let bits = '';
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) return null;
    bits += idx.toString(2).padStart(5, '0');
  }

  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  if (bytes.length === 0) return null;
  return Buffer.from(bytes);
}

/**
 * Generates a cryptographically secure random Base32 TOTP secret (default 160 bits).
 */
export function generateTotpSecret(byteLength = 20): string {
  return encodeBase32(crypto.randomBytes(byteLength));
}

/**
 * Generates an RFC 6238 TOTP code for a given Base32 secret and timestamp.
 */
export function generateTotpCode(
  base32Secret: string,
  options: { timestampMs?: number; stepSeconds?: number; digits?: number; counterOffset?: number } = {}
): string | null {
  const keyBuf = decodeBase32(base32Secret);
  if (!keyBuf) return null;

  const stepSeconds = options.stepSeconds ?? 30;
  const digits = options.digits ?? 6;
  const timestampMs = options.timestampMs ?? Date.now();
  const counterOffset = options.counterOffset ?? 0;
  const counter = Math.floor(timestampMs / 1000 / stepSeconds) + counterOffset;

  const counterBuf = Buffer.alloc(8);
  let ctr = BigInt(counter);
  for (let i = 7; i >= 0; i--) {
    counterBuf[i] = Number(ctr & 0xffn);
    ctr >>= 8n;
  }

  const hmac = crypto.createHmac('sha1', keyBuf).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);

  const modulus = 10 ** digits;
  return String(binary % modulus).padStart(digits, '0');
}

/**
 * Verifies an RFC 6238 TOTP code in constant time across ±window steps.
 * Returns `{ valid: true, matchedStep }` when valid, preventing step replay by callers.
 */
export function verifyTotpCodeWithStep(
  base32Secret: string,
  code: string,
  options: { window?: number; timestampMs?: number; stepSeconds?: number; digits?: number } = {}
): { valid: boolean; matchedStep: number | null } {
  const digits = options.digits ?? 6;
  const normalized = String(code || '').trim();
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) {
    return { valid: false, matchedStep: null };
  }

  const keyBuf = decodeBase32(base32Secret);
  if (!keyBuf) return { valid: false, matchedStep: null };

  const stepSeconds = options.stepSeconds ?? 30;
  const window = options.window ?? 1;
  const timestampMs = options.timestampMs ?? Date.now();
  const currentStep = Math.floor(timestampMs / 1000 / stepSeconds);

  const providedBuf = Buffer.from(normalized, 'utf8');
  for (let delta = -window; delta <= window; delta++) {
    const candidate = generateTotpCode(base32Secret, {
      timestampMs,
      stepSeconds,
      digits,
      counterOffset: delta
    });
    if (!candidate) return { valid: false, matchedStep: null };
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (candidateBuf.length === providedBuf.length && crypto.timingSafeEqual(candidateBuf, providedBuf)) {
      return { valid: true, matchedStep: currentStep + delta };
    }
  }
  return { valid: false, matchedStep: null };
}

export function verifyTotpCode(
  base32Secret: string,
  code: string,
  options: { window?: number; timestampMs?: number; stepSeconds?: number; digits?: number } = {}
): boolean {
  return verifyTotpCodeWithStep(base32Secret, code, options).valid;
}

/**
 * Builds an otpauth:// URI compatible with Google Authenticator, 1Password, and Authy.
 */
export function buildOtpAuthUri(params: {
  secret: string;
  accountName: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'DocSearch Healthcare';
  const label = encodeURIComponent(`${issuer}:${params.accountName}`);
  return `otpauth://totp/${label}?secret=${encodeURIComponent(params.secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Generates single-use CSPRNG recovery codes (formatted XXXX-XXXX).
 */
export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const hex = crypto.randomBytes(4).toString('hex').toUpperCase();
    codes.push(`${hex.slice(0, 4)}-${hex.slice(4, 8)}`);
  }
  return codes;
}

/**
 * Hashes a normalized recovery code with SHA-256 for storage (never store plaintext).
 */
export function hashRecoveryCode(code: string): string {
  const normalized = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(`docsearch_mfa_rc:${normalized}`).digest('hex');
}

/**
 * Verifies a recovery code in constant time and removes it if matched (single-use).
 */
export function verifyAndConsumeRecoveryCode(
  inputCode: string,
  hashedCodes: string[]
): { matched: boolean; remaining: string[] } {
  const normalized = String(inputCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized || !Array.isArray(hashedCodes) || hashedCodes.length === 0) {
    return { matched: false, remaining: Array.isArray(hashedCodes) ? [...hashedCodes] : [] };
  }
  const inputDigest = Buffer.from(hashRecoveryCode(normalized), 'hex');
  let matchedIndex = -1;
  for (let i = 0; i < hashedCodes.length; i++) {
    const storedHex = hashedCodes[i];
    if (typeof storedHex !== 'string' || !/^[0-9a-f]{64}$/i.test(storedHex)) continue;
    const storedBuf = Buffer.from(storedHex, 'hex');
    if (storedBuf.length === inputDigest.length && crypto.timingSafeEqual(storedBuf, inputDigest)) {
      matchedIndex = i;
      break;
    }
  }
  if (matchedIndex === -1) {
    return { matched: false, remaining: [...hashedCodes] };
  }
  const remaining = hashedCodes.filter((_, idx) => idx !== matchedIndex);
  return { matched: true, remaining };
}
