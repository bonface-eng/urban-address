import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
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
        const path = `${dbOrCol.path}/generated-lounge-bill-id`;
        return {
          type: 'document',
          id: 'generated-lounge-bill-id',
          path,
          segments: path.split('/'),
        };
      }
      const baseSegments = Array.isArray(dbOrCol?.segments) ? dbOrCol.segments : [];
      const all = [...baseSegments, ...segments];
      return {
        type: 'document',
        id: all[all.length - 1] || 'generated-lounge-bill-id',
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
    onSnapshot: vi.fn(() => () => {}),
    getDoc: vi.fn().mockResolvedValue({ exists: () => false }),
    updateDoc: vi.fn().mockResolvedValue(undefined),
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

vi.mock('@/lib/telegram/client-notifications', () => ({
  notifyCommittedSale: vi.fn().mockResolvedValue(undefined),
}));

import LoungePOS from './page';

describe('Lounge POS Station Logic', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockBatchSet.mockClear();
    mockBatchUpdate.mockClear();
    mockBatchDelete.mockClear();
    mockBatchCommit.mockClear();
    mockBatchCommit.mockResolvedValue(undefined);
  });

  it('renders table selection and category filters', () => {
    mockUseCollection.mockReturnValue({ data: [], loading: false, error: null });
    render(<LoungePOS />);

    expect(screen.getByText(/Drinks/i)).toBeInTheDocument();
    expect(screen.getByText(/Popular/i)).toBeInTheDocument();
  });

  it('adds items to cart with LOUNGE department and calculates total', async () => {
    mockUseCollection.mockImplementation((q?: any) => {
      if (q?.path === 'inventory') {
        return {
          data: [{ id: 'p1', name: 'Black Coffee', price: 250, unit: 'LOUNGE', department: 'LOUNGE', category: 'Drinks', stockLevel: 100 }],
          loading: false,
          error: null,
        };
      }
      return { data: [], loading: false, error: null };
    });
    render(<LoungePOS />);

    fireEvent.click(screen.getByText(/Black Coffee/i));
    await waitFor(() => {
      expect(screen.getAllByText(/KES 250/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Cart/i).length).toBeGreaterThan(0);
    });

    const saved = JSON.parse(sessionStorage.getItem('uax_lounge_state') || '{}');
    expect(saved.cart).toHaveLength(1);
    expect(saved.cart[0]).toMatchObject({
      productId: 'p1',
      department: 'LOUNGE',
      name: 'Black Coffee',
      price: 250,
      quantity: 1,
    });
  });

  it('prevents adding out of stock items', async () => {
    mockUseCollection.mockReturnValue({
      data: [{ id: 'p2', name: 'Sold Out Item', price: 500, unit: 'LOUNGE', category: 'Food', stockLevel: 0 }],
      loading: false,
      error: null,
    });
    render(<LoungePOS />);

    const item = screen.getByText(/Sold Out Item/i).closest('button');
    expect(item).toBeDisabled();
  });

  it('adds an item and updates its checkout quantity and total', async () => {
    mockUseCollection.mockImplementation((q?: any) => {
      if (q?.path === 'inventory') {
        return {
          data: [{ id: 'l1', name: 'Tea', category: 'Hot Drinks', unit: 'LOUNGE', price: 100, stockLevel: 10 }],
          loading: false,
          error: null,
        };
      }
      return { data: [], loading: false, error: null };
    });
    render(<LoungePOS />);

    fireEvent.click(screen.getByText(/Tea/i));
    await waitFor(() => {
      fireEvent.click(screen.getByRole('button', { name: /Increase Tea quantity/i }));
    });

    expect(screen.getAllByText(/KES 200/i).length).toBeGreaterThan(0);
  });

  it('persists Hold Order with LOUNGE department on order and every cart product', async () => {
    sessionStorage.setItem(
      'uax_lounge_state',
      JSON.stringify({
        tableNumber: '04',
        cart: [
          // Legacy draft cart item missing department in sessionStorage must be normalized
          { productId: 'p-coffee', name: 'Cappuccino', price: 350, quantity: 2, category: 'Drinks', status: 'DRAFT' },
        ],
      })
    );

    mockUseCollection.mockImplementation((q?: any) => {
      if (q?.path === 'inventory') {
        return {
          data: [{ id: 'p-coffee', name: 'Cappuccino', price: 350, unit: 'LOUNGE', department: 'LOUNGE', category: 'Drinks', stockLevel: 25 }],
          loading: false,
          error: null,
        };
      }
      return { data: [], loading: false, error: null };
    });

    render(<LoungePOS />);

    const holdBtn = await screen.findByRole('button', { name: /^Hold$/i });
    fireEvent.click(holdBtn);

    await waitFor(() => {
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });

    expect(mockBatchSet).toHaveBeenCalledTimes(2);
    const [heldCall, masterOrderCall] = mockBatchSet.mock.calls;

    expect(heldCall[0].path).toBe('users/test-uid/held_bills/generated-lounge-bill-id');
    expect(heldCall[1]).toMatchObject({
      type: 'LOUNGE',
      department: 'LOUNGE',
      status: 'PENDING',
      tableNumber: '04',
      total: 700,
      cashierId: 'test-uid',
      items: [
        {
          productId: 'p-coffee',
          department: 'LOUNGE',
          name: 'Cappuccino',
          price: 350,
          quantity: 2,
          category: 'Drinks',
          status: 'COMMITTED',
        },
      ],
    });

    expect(masterOrderCall[0].path).toBe('orders/generated-lounge-bill-id');
    expect(masterOrderCall[1]).toMatchObject({
      type: 'LOUNGE',
      department: 'LOUNGE',
      status: 'PENDING',
      tableNumber: '04',
      total: 700,
      items: [
        expect.objectContaining({
          productId: 'p-coffee',
          department: 'LOUNGE',
          status: 'COMMITTED',
        }),
      ],
    });
  });

  it('recalls a held Lounge bill and preserves LOUNGE department when adding items and re-holding', async () => {
    const heldOrder = {
      id: 'held-tab-01',
      type: 'LOUNGE',
      status: 'PENDING',
      tableNumber: '07',
      total: 450,
      timestamp: Date.now() - 60_000,
      items: [
        { productId: 'p-food', name: 'Samosa Plate', price: 450, quantity: 1, category: 'Food', status: 'COMMITTED' },
      ],
    };

    mockUseCollection.mockImplementation((q?: any) => {
      if (q?.path === 'inventory') {
        return {
          data: [
            { id: 'p-food', name: 'Samosa Plate', price: 450, unit: 'LOUNGE', department: 'LOUNGE', category: 'Food', stockLevel: 15 },
            { id: 'p-drink', name: 'Fresh Juice', price: 300, unit: 'LOUNGE', department: 'LOUNGE', category: 'Drinks', stockLevel: 20 },
          ],
          loading: false,
          error: null,
        };
      }
      if (q?.path?.includes('held_bills')) {
        return { data: [heldOrder], loading: false, error: null };
      }
      return { data: [], loading: false, error: null };
    });

    render(<LoungePOS />);

    fireEvent.click(screen.getByRole('button', { name: /Recall Tab/i }));
    const openBtn = await screen.findByRole('button', { name: /^Open$/i });
    fireEvent.click(openBtn);

    fireEvent.click(screen.getByText(/Fresh Juice/i));

    const kitchenBtn = await screen.findByRole('button', { name: /^Kitchen$/i });
    fireEvent.click(kitchenBtn);

    await waitFor(() => {
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });

    const [heldCall, masterCall] = mockBatchSet.mock.calls;
    expect(heldCall[0].path).toBe('users/test-uid/held_bills/held-tab-01');
    expect(masterCall[0].path).toBe('orders/held-tab-01');
    expect(heldCall[1]).toMatchObject({
      type: 'LOUNGE',
      department: 'LOUNGE',
      tableNumber: '07',
      total: 750,
    });
    expect(heldCall[1].items).toEqual([
      expect.objectContaining({ productId: 'p-food', department: 'LOUNGE', status: 'COMMITTED' }),
      expect.objectContaining({ productId: 'p-drink', department: 'LOUNGE', status: 'COMMITTED' }),
    ]);
  });
});
