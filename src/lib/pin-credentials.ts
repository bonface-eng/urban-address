/**
 * src/lib/pin-credentials.ts
 *
 * Single source of truth for staff PIN hashing and verification.
 *
 * PINs are always salted with a random per-record salt and stretched with
 * scrypt. A server-side pepper is appended to the salt. The pepper has changed
 * shape over the lifetime of the application (dedicated env var -> service
 * role fallback -> built-in fallback), so verification accepts a bounded set
 * of known pepper candidates. This keeps existing valid PINs working without
 * rewriting or resetting any credential.
 *
 * NEVER log a PIN, salt, hash, pepper value, or session token. Only the
 * candidate *identifier* may be logged for diagnostics.
 */

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const PIN_HASH_FORMAT = 'scrypt-v2';
const HASH_BYTES = 64;
const BUILTIN_LEGACY_PEPPER = 'uax-terminal-pin-v2';
const PLACEHOLDER_VALUES = new Set(['[SENSITIVE]', 'changeme', 'replace-me', 'todo']);

function readEnv(name: string | undefined): string {
  const value = (process.env[name || ''] || '').trim();
  return value && !PLACEHOLDER_VALUES.has(value) ? value : '';
}

/** Pepper used when creating a NEW credential. Never silently changes an existing hash. */
export function getActivePinPepper(): string {
  return readEnv('STAFF_PIN_PEPPER') || readEnv('SUPABASE_SERVICE_ROLE_KEY') || BUILTIN_LEGACY_PEPPER;
}

export interface PinPepperCandidate {
  /** Non-sensitive identifier suitable for diagnostic logs. */
  id: string;
  /** Secret value; never log this. */
  value: string;
}

/**
 * Ordered, de-duplicated pepper candidates. The first entry is the active
 * pepper, followed by explicitly configured legacy peppers, then the historic
 * fallbacks used by previous deployments.
 */
export function getPinPepperCandidates(): PinPepperCandidate[] {
  const candidates: PinPepperCandidate[] = [];
  const push = (id: string, value: string) => {
    const clean = value.trim();
    if (clean && !candidates.some((candidate) => candidate.value === clean)) {
      candidates.push({ id, value: clean });
    }
  };

  push('active', readEnv('STAFF_PIN_PEPPER'));

  const legacyList = readEnv('STAFF_PIN_LEGACY_PEPPERS');
  if (legacyList) {
    legacyList
      .split(',')
      .map((value, index) => ({ id: `configured-legacy-${index + 1}`, value: value.trim() }))
      .forEach(({ id, value }) => push(id, value));
  }

  push('service-role-fallback', readEnv('SUPABASE_SERVICE_ROLE_KEY'));
  push('builtin-legacy', BUILTIN_LEGACY_PEPPER);

  return candidates.length > 0 ? candidates : [{ id: 'builtin-legacy', value: BUILTIN_LEGACY_PEPPER }];
}

function hashWithPepper(pin: string, salt: string, pepper: string): string {
  return scryptSync(pin, salt + pepper, HASH_BYTES).toString('hex');
}

export interface PinCredential {
  salt: string;
  hash: string;
}

export function createPinCredential(pin: string): PinCredential {
  if (!/^\d{4}$/.test(pin)) throw new Error('PIN must be four digits.');
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: hashWithPepper(pin, salt, getActivePinPepper()) };
}

export interface PinVerificationResult {
  valid: boolean;
  /** Non-sensitive pepper identifier when a match was found. */
  pepperId: string | null;
  hashFormat: typeof PIN_HASH_FORMAT | 'unrecognized';
}

/**
 * Verifies a PIN against one stored credential, trying every known pepper.
 * All candidates are evaluated (no early exit) so matching does not leak
 * information through timing differences.
 */
export function verifyPinCredential(pin: string, salt: string, expectedHash: string): PinVerificationResult {
  const invalid: PinVerificationResult = { valid: false, pepperId: null, hashFormat: 'unrecognized' };
  if (!salt || !expectedHash) return invalid;
  if (!/^[0-9a-f]+$/i.test(expectedHash)) return invalid;

  const expected = Buffer.from(expectedHash, 'hex');
  if (expected.length !== HASH_BYTES) return invalid;

  let matchedId: string | null = null;
  for (const candidate of getPinPepperCandidates()) {
    const actual = Buffer.from(hashWithPepper(pin, salt, candidate.value), 'hex');
    if (timingSafeEqual(expected, actual)) matchedId = candidate.id;
  }

  return matchedId
    ? { valid: true, pepperId: matchedId, hashFormat: PIN_HASH_FORMAT }
    : { valid: false, pepperId: null, hashFormat: PIN_HASH_FORMAT };
}

/** Redacts an identifier for safe diagnostic logging. */
export function maskIdentifier(value: string | null | undefined): string {
  const clean = String(value || '').trim();
  if (!clean) return '(none)';
  if (clean.length <= 8) return `${clean.slice(0, 1)}***`;
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

export interface PinAttemptState {
  failures: number;
  blockedUntil: number;
  retryAfterMs: number;
}

/**
 * Small in-process brute-force guard keyed by staff identity + terminal.
 * A durable DB counter should be added in a migration if the deployment runs
 * multiple server instances; this limiter is defense-in-depth and never
 * replaces authorization checks.
 */
export function createPinAttemptLimiter(maxFailures = 5, windowMs = 10 * 60_000) {
  const attempts = new Map<string, { failures: number; blockedUntil: number }>();

  const prune = (key: string, now: number) => {
    const state = attempts.get(key);
    if (state && state.blockedUntil > 0 && state.blockedUntil <= now) attempts.delete(key);
  };

  return {
    check(key: string, now = Date.now()): PinAttemptState {
      prune(key, now);
      const state = attempts.get(key);
      if (!state) return { failures: 0, blockedUntil: 0, retryAfterMs: 0 };
      return {
        failures: state.failures,
        blockedUntil: state.blockedUntil,
        retryAfterMs: Math.max(0, state.blockedUntil - now),
      };
    },
    recordFailure(key: string, now = Date.now()): PinAttemptState {
      prune(key, now);
      const state = attempts.get(key) || { failures: 0, blockedUntil: 0 };
      const failures = state.failures + 1;
      const blockedUntil = failures >= maxFailures ? now + windowMs : 0;
      const next = { failures: blockedUntil ? 0 : failures, blockedUntil };
      attempts.set(key, next);
      return { ...next, retryAfterMs: Math.max(0, blockedUntil - now) };
    },
    clear(key: string) {
      attempts.delete(key);
    },
  };
}

export const terminalPinAttemptLimiter = createPinAttemptLimiter();
