import { describe, expect, it } from 'vitest';
import { documentToRow, resolveTablePath } from './table-map';

describe('vehicle document mapping', () => {
  it('keeps the normalized plate key and omits unsupported timestamp columns', () => {
    const row = documentToRow(resolveTablePath(['vehicles', 'GKC753A']), {
      plateNumber: 'GKC753A',
      make: 'Toyota',
      createdAt: 1_700_000_000_000,
      updatedAt: 1_700_000_000_000,
    });

    expect(row).toMatchObject({ id: 'GKC753A', plate_number: 'GKC753A', make: 'Toyota' });
    expect(row).not.toHaveProperty('firebase_id');
    expect(row).not.toHaveProperty('created_at_ms');
    expect(row).not.toHaveProperty('updated_at_ms');
  });
});
