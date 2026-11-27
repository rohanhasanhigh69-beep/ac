import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { StoredTokenRecord, loadStore, persistStore } from './store';

// In-memory web session tokens (cleared on process restart, verified via Bearer header)
const activeWebSessions = new Map<string, { createdAt: number }>();

export function hashSecret(secret: string, saltHex?: string): {
  salt: string;
  hash: string;
} {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifySecret(
  candidate: string,
  salt: string,
  expectedHashHex: string,
): boolean {
  const derived = crypto.scryptSync(candidate, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export async function getAuthStatus() {
  const store = await loadStore();
  const envConfigured = Boolean(process.env.BACKEND_API_SECRET?.trim());
  const claimed = Boolean(store.auth.adminPasscodeHash);
  return {
    protected: envConfigured || claimed,
    mode: envConfigured
      ? ('env_secret' as const)
      : claimed
        ? ('claimed_passcode' as const)
        : ('unclaimed_preview' as const),
    tokenCount: store.auth.tokens.length,
    tokens: store.auth.tokens.map((t) => ({
      id: t.id,
      label: t.label,
      prefix: t.prefix,
      createdAt: t.createdAt,
      lastUsedAt: t.lastUsedAt,
    })),
  };
}

export async function claimPasscode(passcode: string): Promise<string> {
  if (process.env.BACKEND_API_SECRET?.trim()) {
    throw new Error('BACKEND_API_SECRET is configured in environment secrets.');
  }
  const trimmed = passcode.trim();
  if (trimmed.length < 6) {
    throw new Error('Passcode must be at least 6 characters long.');
  }
  const store = await loadStore();
  if (store.auth.adminPasscodeHash) {
    throw new Error('Admin passcode has already been claimed.');
  }
  const { salt, hash } = hashSecret(trimmed);
  store.auth.adminPasscodeSalt = salt;
  store.auth.adminPasscodeHash = hash;
  await persistStore(store);

  const sessionToken = `web_${crypto.randomBytes(24).toString('hex')}`;
  activeWebSessions.set(sessionToken, { createdAt: Date.now() });
  return sessionToken;
}

export async function loginWithPasscode(passcode: string): Promise<string | null> {
  const envSecret = process.env.BACKEND_API_SECRET?.trim();
  if (envSecret) {
    const bufA = Buffer.from(passcode);
    const bufB = Buffer.from(envSecret);
    if (bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB)) {
      const sessionToken = `web_${crypto.randomBytes(24).toString('hex')}`;
      activeWebSessions.set(sessionToken, { createdAt: Date.now() });
      return sessionToken;
    }
    return null;
  }

  const store = await loadStore();
  if (!store.auth.adminPasscodeHash || !store.auth.adminPasscodeSalt) {
    return null;
  }
  const ok = verifySecret(
    passcode,
    store.auth.adminPasscodeSalt,
    store.auth.adminPasscodeHash,
  );
  if (!ok) return null;

  const sessionToken = `web_${crypto.randomBytes(24).toString('hex')}`;
  activeWebSessions.set(sessionToken, { createdAt: Date.now() });
  return sessionToken;
}

export async function createIosApiToken(label: string): Promise<{
  id: string;
  label: string;
  prefix: string;
  rawToken: string;
  createdAt: string;
}> {
  const store = await loadStore();
  const rawToken = `gree_ios_${crypto.randomBytes(24).toString('hex')}`;
  const prefix = rawToken.slice(0, 14);
  const { salt, hash } = hashSecret(rawToken);
  const record: StoredTokenRecord = {
    id: crypto.randomUUID(),
    label: label.trim() || 'iPhone Siri & App',
    prefix,
    salt,
    hash,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  store.auth.tokens.unshift(record);
  await persistStore(store);
  return {
    id: record.id,
    label: record.label,
    prefix: record.prefix,
    rawToken,
    createdAt: record.createdAt,
  };
}

export async function revokeIosApiToken(id: string): Promise<boolean> {
  const store = await loadStore();
  const before = store.auth.tokens.length;
  store.auth.tokens = store.auth.tokens.filter((t) => t.id !== id);
  if (store.auth.tokens.length === before) return false;
  await persistStore(store);
  return true;
}

export async function isAuthorizedBearer(
  bearerToken: string | undefined,
): Promise<boolean> {
  const status = await getAuthStatus();
  if (!status.protected) {
    return true;
  }
  if (!bearerToken) return false;

  const envSecret = process.env.BACKEND_API_SECRET?.trim();
  if (envSecret) {
    const a = Buffer.from(bearerToken);
    const b = Buffer.from(envSecret);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  if (activeWebSessions.has(bearerToken)) {
    return true;
  }

  const store = await loadStore();
  for (const record of store.auth.tokens) {
    if (verifySecret(bearerToken, record.salt, record.hash)) {
      record.lastUsedAt = new Date().toISOString();
      await persistStore(store);
      return true;
    }
  }
  return false;
}

export function extractBearerToken(req: Request): string | undefined {
  const header = req.header('Authorization');
  if (!header) return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : undefined;
}

export function requireAuthMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const token = extractBearerToken(req);
  isAuthorizedBearer(token)
    .then((ok) => {
      if (!ok) {
        res.status(401).json({
          error: 'Unauthorized. Provide a valid Bearer token or unlock with your passcode.',
        });
        return;
      }
      next();
    })
    .catch((err) => {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Authentication check failed.',
      });
    });
}
