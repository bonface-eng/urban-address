import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

let onNextCb: any;
let onErrorCb: any;
vi.mock('@/lib/db', () => ({
  onSnapshot: (_q: any, onNext: any, onError: any) => {
    onNextCb = onNext;
    onErrorCb = onError;
    return () => {};
  },
}));
vi.mock('./error-emitter', () => ({ errorEmitter: { emit: vi.fn() } }));
vi.mock('./errors', () => ({ FirestorePermissionError: class extends Error { code = 'permission-denied'; } }));
vi.mock('@/lib/public-errors', () => ({ toPublicServiceError: (e: any) => e }));

import { useCollection } from './use-collection';

describe('useCollection transient error handling', () => {
  beforeEach(() => { onNextCb = undefined; onErrorCb = undefined; });

  it('keeps last good data when a background refresh errors', async () => {
    const q = { _query: { path: { segments: ['profiles'] } } } as any;
    const { result } = renderHook(() => useCollection<any>(q));

    onNextCb({ docs: [{ id: 'u1', data: () => ({ role: 'CASHIER' }) }], docChanges: () => [{ type: 'added' }] });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data?.[0]?.role).toBe('CASHIER');

    onErrorCb({ code: 'unknown', message: 'network' });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.data?.[0]?.role).toBe('CASHIER');
  });
});
