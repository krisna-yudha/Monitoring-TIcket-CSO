import crypto from 'node:crypto';
import type { AuthTokenPayload, UserRole } from '../types/domain.js';

const SCRYPT_KEY_LEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) {
    return false;
  }
  try {
    const derived = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) {
      return false;
    }
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function fromBase64Url(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64').toString('utf8');
}

export function signAuthToken(
  user: { id: string; username: string; name: string; role: UserRole; subRole?: string | null },
  secret: string,
  ttlHours: number,
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: AuthTokenPayload = {
    sub: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    subRole: user.subRole ?? null,
    iat: nowSec,
    exp: nowSec + Math.round(ttlHours * 3600),
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const signingInput = `${header}.${encodedPayload}`;
  const signature = toBase64Url(
    crypto.createHmac('sha256', secret).update(signingInput).digest(),
  );
  return `${signingInput}.${signature}`;
}

export function verifyAuthToken(token: string, secret: string): AuthTokenPayload | null {
  const segments = token.split('.');
  if (segments.length !== 3) {
    return null;
  }
  const [header, payloadSeg, signatureSeg] = segments;
  if (!header || !payloadSeg || !signatureSeg) {
    return null;
  }

  const signingInput = `${header}.${payloadSeg}`;
  const expectedSig = toBase64Url(
    crypto.createHmac('sha256', secret).update(signingInput).digest(),
  );

  const sigBuf = Buffer.from(signatureSeg, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(payloadSeg)) as AuthTokenPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed.sub || !parsed.role || parsed.exp <= nowSec) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
