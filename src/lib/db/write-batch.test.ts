import { describe, expect, it, vi } from 'vitest';
import { doc, WriteBatch } from './query-client';

describe('WriteBatch failure context', () => {
  it('keeps the provider error and identifies the failed write', async () => {
    const error = { code: '42501', message: 'row-level security policy violation' };
    const client = {
      from: vi.fn(() => ({
        update: vi.fn(() => ({
          eq: vi.fn(async () => ({ error })),
        })),
      })),
    };
    const reference = doc({ client }, 'orders', 'order-123');
    const batch = new WriteBatch().update(reference, { total: 25 });

    await expect(batch.commit()).rejects.toMatchObject({
      code: 'permission-denied',
      message: 'row-level security policy violation',
      operationPath: 'orders/order-123',
      operationType: 'update',
    });
  });
});
