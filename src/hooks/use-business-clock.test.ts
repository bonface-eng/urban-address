import { describe, expect, it } from 'vitest';
import { zonedStartOfDayMs } from './use-business-clock';

describe('zonedStartOfDayMs (Africa/Nairobi)', () => {
  it('returns Nairobi midnight as UTC-3 epoch ms', () => {
    // 2026-12-15 00:00:00+03:00 == 2026-12-14T21:00:00Z
    expect(zonedStartOfDayMs('Africa/Nairobi', 2026, 12, 15)).toBe(Date.UTC(2026, 11, 14, 21, 0, 0));
  });

  it('handles month boundaries', () => {
    // 2026-01-01 00:00:00+03:00 == 2025-12-31T21:00:00Z
    expect(zonedStartOfDayMs('Africa/Nairobi', 2026, 1, 1)).toBe(Date.UTC(2025, 11, 31, 21, 0, 0));
  });
});
