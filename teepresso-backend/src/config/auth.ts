import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';

export interface AuthUserPayload {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  iat?: number;
  exp?: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUserPayload;
    }
  }
}

const SCRYPT_KEYLEN = 64;
const DEFAULT_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const STAFF_ROLES = new Set(['admin', 'manager', 'editor']);

/**
 * Constant-time UTF-8 string comparison to avoid timing side channels.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Hash a plaintext password using scrypt with a random 16-byte salt.
 * Output format: scrypt$<saltHex>$<hashHex>
 */
export function hashPassword(password: string): string {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const hashHex = crypto.scryptSync(password, saltHex, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${saltHex}$${hashHex}`;
}

/**
 * Verify a plaintext password against a stored scrypt$ hash or legacy plaintext password.
 */
export function verifyPassword(
  plain: string,
  stored: string | null | undefined
): { ok: boolean; needsRehash: boolean } {
  if (!plain || !stored) {
    return { ok: false, needsRehash: false };
  }

  if (stored.startsWith('scrypt$')) {
    const parts = stored.split('$');
    if (parts.length !== 3) {
      return { ok: false, needsRehash: false };
    }
    const [, saltHex, hashHex] = parts;
    if (!saltHex || !hashHex) {
      return { ok: false, needsRehash: false };
    }

    try {
      const storedBuf = Buffer.from(hashHex, 'hex');
      if (storedBuf.length === 0) {
        return { ok: false, needsRehash: false };
      }
      const derivedBuf = crypto.scryptSync(plain, saltHex, storedBuf.length);
      if (derivedBuf.length !== storedBuf.length) {
        return { ok: false, needsRehash: false };
      }
      return {
        ok: crypto.timingSafeEqual(derivedBuf, storedBuf),
        needsRehash: false,
      };
    } catch {
      return { ok: false, needsRehash: false };
    }
  }

  // Legacy plaintext password stored in DB: verify constant-time and flag for transparent upgrade
  const ok = timingSafeEqualStrings(plain, stored);
  return { ok, needsRehash: true };
}

function getJwtKey(): Buffer | string {
  const envSecret = process.env.JWT_SECRET?.trim();
  if (envSecret) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET environment variable must be configured in production');
  }
  return crypto
    .createHash('sha256')
    .update((process.env.DATABASE_URL || 'local-dev') + ':teepresso-jwt-v1')
    .digest();
}

/**
 * Sign an HS256 JWT token using Node built-in crypto.
 */
export function signToken(
  payload: Omit<AuthUserPayload, 'iat' | 'exp'>,
  expiresInSeconds: number = DEFAULT_TOKEN_TTL_SECONDS
): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: AuthUserPayload = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds,
  };

  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;

  const signatureB64 = crypto
    .createHmac('sha256', getJwtKey())
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signatureB64}`;
}

/**
 * Verify an HS256 JWT token and return its decoded payload, or null if invalid/expired.
 */
export function verifyToken(token: string): AuthUserPayload | null {
  if (!token || typeof token !== 'string') {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    return null;
  }

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    if (header?.alg !== 'HS256') {
      return null;
    }

    const expectedSig = crypto
      .createHmac('sha256', getJwtKey())
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const providedSig = Buffer.from(sigB64, 'base64url');

    if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AuthUserPayload;
    if (!payload || typeof payload.id !== 'string' || typeof payload.role !== 'string') {
      return null;
    }

    if (typeof payload.exp === 'number') {
      const now = Math.floor(Date.now() / 1000);
      if (now >= payload.exp) {
        return null;
      }
    }

    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function isStaffRole(role?: string | null): boolean {
  return STAFF_ROLES.has(String(role || '').toLowerCase());
}

/**
 * Require a valid Bearer JWT in Authorization header. Responds 401 if missing or invalid.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }

  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ success: false, message: 'Invalid or expired authentication token' });
    return;
  }

  req.user = payload;
  next();
}

/**
 * Optionally attach req.user if a valid Bearer JWT is provided; never rejects missing/invalid tokens.
 */
export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload) {
      req.user = payload;
    }
  }
  next();
}

/**
 * Require the authenticated user to hold one of the specified roles.
 */
export function requireRole(...roles: string[]) {
  const allowedRoles = new Set(roles.map((r) => r.toLowerCase()));
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ success: false, message: 'Authentication required' });
      return;
    }

    const userRole = String(req.user.role || '').toLowerCase();
    if (!allowedRoles.has(userRole)) {
      res.status(403).json({ success: false, message: 'Insufficient permissions for this action' });
      return;
    }

    next();
  };
}
