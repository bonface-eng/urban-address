import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockUseCollection } from '@/test/setup';

const mockBatchSet = vi.fn();
const mockBatchUpdate = vi.fn();
const mockBatchDelete = vi.fn();
const mockBatchCommit = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/db', async () => {
  const actual = await vi.importActual<typeof import('@/lib/db')>('@/lib/db');
  return {
    ...actual,
    collection: (_db: any, ...segments: string[]) => ({
      type: 'collection',
      id: segments[segments.length - 1] || '',
      path: segments.join('/'),
      segments,
    }),
    doc: (dbOrCol: any, ...segments: string[]) => {
      if (dbOrCol?.type === 'collection' && segments.length === 0) {
        const path = `${dbOrCol.path}/generated-store-bill-id`;
        return {
          type: 'document',
          id: 'generated-store-bill-id',
          path,
          segments: path.split('/'),
        };
      }
      const baseSegments = Array.isArray(dbOrCol?.segments) ? dbOrCol.segments : [];
      const all = [...baseSegments, ...segments];
      return {
        type: 'document',
        id: all[all.length - 1] || 'generated-store-bill-id',
        path: all.join('/'),
        segments: all,
      };
    },
    query: (base: any, ...constraints: any[]) => ({
      type: 'query',
      path: base?.path || '',
      segments: base?.segments || [],
      constraints,
    }),
    where: (field: string, op: string, value: any) => ({ type: 'where', field, op, value }),
    orderBy: (field: string, direction = 'asc') => ({ type: 'orderBy', field, direction }),
    limit: (count: number) => ({ type: 'limit', count }),
    getDoc: vi.fn().mockResolvedValue({ exists: () => false }),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    setDoc: vi.fn().mockResolvedValue(undefined),
    addDoc: vi.fn().mockResolvedValue({ id: 'generated-doc-id' }),
    increment: (n: number) => ({ __op: 'increment', value: n }),
    writeBatch: () => ({
      set: mockBatchSet,
      update: mockBatchUpdate,
      delete: mockBatchDelete,
      commit: mockBatchCommit,
    }),
  };
});

vi.mock('@/lib/hardware-service', () => ({
  HardwareService: { printReceipt: vi.fn().mockResolvedValue({ success: true }) },
}));

import StorePOS from './page';

describe('Store POS Station Logic', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/store');
    mockBatchSet.mockClear();
    mockBatchUpdate.mockClear();
    mockBatchDelete.mockClear();
    mockBatchCommit.mockClear();
    mockBatchCommit.mockResolvedValue(undefined);
  });

  it('keeps Store and Auto Accessories products in separate catalogs', () => {
    const mockProducts = [
      { id: 's1', name: 'Oto Degreaser', category: 'Car Care', department: 'STORE', unit: 'STORE', price: 4500, stockLevel: 10 },
      { id: 's2', name: 'Afia 500ml', category: 'Beverages', department: 'STORE', unit: 'STORE', price: 500, stockLevel: 50 },
      { id: 'legacy', name: 'Legacy Store Item', category: 'Other', department: null, unit: 'STORE', price: 250, stockLevel: 6 },
      { id: 'a1', name: 'Auto Only Test Item', category: 'Car Care', department: 'AUTO_ACCESSORIES', unit: 'STORE', price: 4500, stockLevel: 10 },
    ];

    mockUseCollection.mockImplementation((q?: any) => {
      if (q?.path === 'inventory') {
        return { data: mockProducts, loading: false, error: null };
      }
      return { data: [], loading: false, error: null };
    });
    render(<StorePOS />);

    expect(screen.getByText(/Afia 500ml/i)).toBeInTheDocument();
    expect(screen.getByText(/Oto Degreaser/i)).toBeInTheDocument();
    expect(screen.getByText(/Legacy Store Item/i)).toBeInTheDocument();
    expect(screen.queryByText(/Auto Only Test Item/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Car Care' }));
    expect(screen.getByText(/Oto Degreaser/i)).toBeInTheDocument();
    expect(screen.queryByText(/Afia 500ml/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Auto Accessories' }));
    expect(screen.getByText(/Auto Only Test Item/i)).toBeInTheDocument();
    expect(screen.queryByText(/Oto Degreaser/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Afia 500ml/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Car Care' }));
    expect(screen.getByText(/Auto Only Test Item/i)).toBeInTheDocument();
  });

  it('updates quantity in cart', async () => {
    const mockProducts = [{ id: 's1', name: 'Item', category: 'Beverages', department: 'STORE', unit: 'STORE', price: 100, stockLevel: 10 }];
    mockUseCollection.mockImplementation((q?: any) => {
      if (q?.path === 'inventory') {
        return { data: mockProducts, loading: false, error: null };
      }
      return { data: [], loading: false, error: null };
    });
    render(<StorePOS />);

    fireEvent.click(screen.getByText(/Item/i));

    await waitFor(() => {
      const plusBtn = screen.getByRole('button', { name: /Increase Item quantity/i });
      fireEvent.click(plusBtn);
    });

    expect(screen.getAllByText(/KES 200/i).length).toBeGreaterThan(0);
  });

  it('holds Store and Auto Accessories bills with authoritative department on order and items', async () => {
    const mockProducts = [
      { id: 's2', name: 'Afia 500ml', category: 'Beverages', department: 'STORE', unit: 'STORE', price: 500, stockLevel: 50 },
      { id: 'a1', name: 'Brake Pad Kit', category: 'Vehicle Parts', department: 'AUTO_ACCESSORIES', unit: 'STORE', price: 3200, stockLevel: 8 },
    ];

    mockUseCollection.mockImplementation((q?: any) => {
      if (q?.path === 'inventory') {
        return { data: mockProducts, loading: false, error: null };
      }
      return { data: [], loading: false, error: null };
    });

    render(<StorePOS />);

    // 1. Hold a STORE order
    fireEvent.click(screen.getByText(/Afia 500ml/i));
    const holdStoreBtn = await screen.findByRole('button', { name: /Hold Bill/i });
    fireEvent.click(holdStoreBtn);

    await waitFor(() => {
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });

    expect(mockBatchSet).toHaveBeenCalledTimes(2);
    expect(mockBatchSet.mock.calls[0][0].path).toBe('users/test-uid/held_bills/generated-store-bill-id');
    expect(mockBatchSet.mock.calls[0][1]).toMatchObject({
      type: 'STORE',
      department: 'STORE',
      status: 'PENDING',
      total: 500,
      items: [
        expect.objectContaining({
          productId: 's2',
          department: 'STORE',
          status: 'COMMITTED',
        }),
      ],
    });
    expect(mockBatchSet.mock.calls[1][0].path).toBe('orders/generated-store-bill-id');
    expect(mockBatchSet.mock.calls[1][1]).toMatchObject({
      type: 'STORE',
      department: 'STORE',
      status: 'PENDING',
    });

    // 2. Start next order and hold an AUTO_ACCESSORIES order
    const nextBtn = await screen.findByRole('button', { name: /Next Order/i });
    fireEvent.click(nextBtn);

    mockBatchSet.mockClear();
    mockBatchCommit.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Auto Accessories' }));
    fireEvent.click(screen.getByText(/Brake Pad Kit/i));

    const holdAutoBtn = await screen.findByRole('button', { name: /Hold Bill/i });
    fireEvent.click(holdAutoBtn);

    await waitFor(() => {
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });

    expect(mockBatchSet.mock.calls[0][1]).toMatchObject({
      type: 'STORE',
      department: 'AUTO_ACCESSORIES',
      status: 'PENDING',
      total: 3200,
      items: [
        expect.objectContaining({
          productId: 'a1',
          department: 'AUTO_ACCESSORIES',
          status: 'COMMITTED',
        }),
      ],
    });
  });
});
