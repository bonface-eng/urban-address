import { describe, expect, it } from 'vitest';
import { safeIncidentSummary } from './incident-utils';

describe('safeIncidentSummary', () => {
  it('redacts credentials, contact details and URLs', () => {
    const result = safeIncidentSummary('https://example.test/x from alex@example.test token=abc password:xyz 0712345678');
    expect(result).toContain('[url]');
    expect(result).toContain('[email]');
    expect(result).toContain('token=[redacted]');
    expect(result).toContain('password=[redacted]');
    expect(result).toContain('[phone]');
  });

  it('fits the system incident database message constraint', () => {
    expect(safeIncidentSummary('x'.repeat(800))).toHaveLength(500);
  });
});
