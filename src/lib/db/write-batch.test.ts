import { describe, expect, it, vi } from 'vitest';
import { doc, WriteBatch } from './query-client';

describe('WriteBatch failure context', () => {
  it('keeps the provider error and identifies the failed write', async () => {
    const error = { code: '42501', message: 'row-level security policy violation' };
    const client = {
      auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: 'test-token', user: { id: 'staff-uid' } } }, error: null })) },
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
      authUserId: 'staff-uid',
    });
  });

  it('refuses to write when the staff session is missing', async () => {
    const client = {
      auth: { getSession: vi.fn(async () => ({ data: { session: null }, error: null })) },
      from: vi.fn(),
    };
    const reference = doc({ client }, 'orders', 'order-123');
    const batch = new WriteBatch().update(reference, { total: 25 });

    await expect(batch.commit()).rejects.toMatchObject({
      code: 'unauthenticated',
      message: 'Your staff session is unavailable. Sign in again before completing this transaction.',
    });
    expect(client.from).not.toHaveBeenCalled();
  });
});
