import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { scryptSync } from 'node:crypto';
import {
  createPinCredential,
  createPinAttemptLimiter,
  getActivePinPepper,
  getPinPepperCandidates,
  maskIdentifier,
  verifyPinCredential,
} from './pin-credentials';

const ENV_KEYS = ['STAFF_PIN_PEPPER', 'STAFF_PIN_LEGACY_PEPPERS', 'SUPABASE_SERVICE_ROLE_KEY'] as const;
const originalEnv: Record<string, string | undefined> = {};

describe('PIN credential compatibility', () => {
  beforeEach(() => {
    for (const key of ENV_KEYS) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  });

  it('creates and verifies a PIN with the active pepper', () => {
    process.env.STAFF_PIN_PEPPER = 'pepper-current';
    const credential = createPinCredential('4821');
    expect(credential.hash).not.toContain('4821');
    const result = verifyPinCredential('4821', credential.salt, credential.hash);
    expect(result.valid).toBe(true);
    expect(result.pepperId).toBe('active');
    expect(verifyPinCredential('4822', credential.salt, credential.hash).valid).toBe(false);
  });

  it('accepts a legacy hash created with an older pepper without rewriting it', () => {
    // Simulates a production credential written before the pepper fallback changed.
    const salt = 'legacy-salt';
    const legacyHash = scryptSync('1234', salt + 'old-production-pepper', 64).toString('hex');
    process.env.STAFF_PIN_PEPPER = 'new-pepper';
    process.env.STAFF_PIN_LEGACY_PEPPERS = 'old-production-pepper';

    expect(getActivePinPepper()).toBe('new-pepper');
    expect(getPinPepperCandidates().map((candidate) => candidate.id)).toContain('configured-legacy-1');
    expect(verifyPinCredential('1234', salt, legacyHash).valid).toBe(true);
    expect(verifyPinCredential('9999', salt, legacyHash).valid).toBe(false);
  });

  it('accepts the historic service-role fallback pepper', () => {
    const salt = 'salt-two';
    const legacyHash = scryptSync('7777', salt + 'the-service-role-key', 64).toString('hex');
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'the-service-role-key';

    expect(verifyPinCredential('7777', salt, legacyHash).valid).toBe(true);
  });

  it('rejects malformed credential records instead of throwing', () => {
    expect(verifyPinCredential('1234', '', '').valid).toBe(false);
    expect(verifyPinCredential('1234', 'salt', 'not-hex').valid).toBe(false);
    expect(verifyPinCredential('1234', 'salt', 'abcd').valid).toBe(false);
  });

  it('redacts identifiers for logs', () => {
    expect(maskIdentifier('fc16eca3-6168-4302-8262-b5c2f0132d14')).toBe('fc16...2d14');
    expect(maskIdentifier('abc')).toBe('a***');
    expect(maskIdentifier('')).toBe('(none)');
  });
});

describe('PIN attempt limiter', () => {
  it('blocks after repeated failures and clears after a successful PIN', () => {
    const limiter = createPinAttemptLimiter(3, 60_000);
    const key = 'staff:terminal';

    expect(limiter.check(key, 0).blockedUntil).toBe(0);
    limiter.recordFailure(key, 0);
    limiter.recordFailure(key, 1);
    const third = limiter.recordFailure(key, 2);
    expect(third.blockedUntil).toBe(60_002);
    expect(limiter.check(key, 10).retryAfterMs).toBe(59_992);
    limiter.clear(key);
    expect(limiter.check(key, 10).blockedUntil).toBe(0);
  });
});
