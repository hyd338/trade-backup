import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function buildOtpAuthUri(params: {
  secret: string;
  accountEmail: string;
  uid: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'Trade Engine';
  const label = encodeURIComponent(`${issuer}:${params.uid} (${params.accountEmail})`);
  const query = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function generateTotpAtCounter(secret: string, counter: number): string {
  const key = decodeBase32(secret);
  const counterBuf = Buffer.alloc(8);
  let c = BigInt(counter);
  for (let i = 7; i >= 0; i -= 1) {
    counterBuf[i] = Number(c & 0xffn);
    c >>= 8n;
  }
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 1_000_000;
  return otp.toString().padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string, windowSteps = 1): boolean {
  const cleanCode = String(code || '').replace(/\D/g, '');
  if (!secret || cleanCode.length !== 6) return false;
  const currentStep = Math.floor(Date.now() / 30_000);
  const providedBuf = Buffer.from(cleanCode, 'utf8');
  for (let offset = -windowSteps; offset <= windowSteps; offset += 1) {
    const expected = generateTotpAtCounter(secret, currentStep + offset);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return true;
    }
  }
  return false;
}
