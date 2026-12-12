
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import InventoryCatalogue from './page';
import { mockUseCollection, mockUseProfile } from '@/test/setup';

const { mockRecoveryRpc } = vi.hoisted(() => ({ mockRecoveryRpc: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({
  getSupabaseBrowserClient: () => ({ rpc: mockRecoveryRpc }),
}));

describe('Master Catalog Operations', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/inventory');
    localStorage.clear();
  });
  it('opens product registry dialog on button click', () => {
    mockUseCollection.mockReturnValue({ data: [], loading: false });
    render(<InventoryCatalogue />);
    
    const addBtn = screen.getByRole('button', { name: /Add Item/i });
    fireEvent.click(addBtn);
    
    expect(screen.getByText(/Add product/i)).toBeInTheDocument();
    expect(screen.getByText(/Product information/i)).toBeInTheDocument();
  });

  it('switches between unit catalogs correctly', () => {
    mockUseCollection.mockReturnValue({
      data: [
        { id: '1', name: 'Engine Oil', unit: 'STORE', category: 'Oils', price: 1000, stockLevel: 5, minStock: 1 },
        { id: '2', name: 'Espresso', unit: 'LOUNGE', category: 'Drinks', price: 200, stockLevel: 10, minStock: 2 }
      ],
      loading: false
    });

    render(<InventoryCatalogue />);
    
    expect(screen.getByText(/Engine Oil/i)).toBeInTheDocument();
    expect(screen.queryByText(/Espresso/i)).not.toBeInTheDocument();
  });

  it('opens product details workflow for inventory rows', async () => {
    mockUseProfile.mockReturnValue({
      isSuperAdmin: true,
      profile: { uid: 'admin' },
      role: 'ADMIN'
    } as any);

    mockUseCollection.mockReturnValue({
      data: [{ id: '1', name: 'Scrap Item', unit: 'STORE', category: 'Other', price: 0, stockLevel: 0, minStock: 0 }],
      loading: false
    });

    render(<InventoryCatalogue />);
    
    const row = screen.getByText(/Scrap Item/i).closest('tr');
    const actionButtons = row?.querySelectorAll('button');
    expect(actionButtons && actionButtons.length).toBeGreaterThan(0);
  });

  it('counts review flags from the camel-cased inventory row', () => {
    mockUseCollection.mockReturnValue({
      data: [{
        id: 'review-item', name: 'Barcode Review Item', unit: 'STORE', category: 'Other',
        price: 500, stockLevel: 2, minStock: 1, needsReview: true, reviewNotes: 'Barcode needs review',
      }],
      loading: false,
    });

    render(<InventoryCatalogue />);

    expect(screen.getByRole('button', { name: 'Needs Review (1)' })).toBeInTheDocument();
  });

  it('runs the stocktake recovery through the authenticated database function', async () => {
    mockUseProfile.mockReturnValue({
      isSuperAdmin: true,
      profile: { uid: 'admin', role: 'SUPER_ADMIN' },
      role: 'SUPER_ADMIN'
    } as any);
    mockUseCollection.mockReturnValue({
      data: [{
        id: 'product-1', name: 'Oto Degreaser', unit: 'STORE', department: 'AUTO_ACCESSORIES',
        sourceRef: 'INVENTORY-PDF:STORE:source-1', category: 'Car Care', price: 650, stockLevel: 3, minStock: 5,
      }],
      loading: false,
    });
    mockRecoveryRpc.mockResolvedValue({ data: 1, error: null });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<InventoryCatalogue />);
    fireEvent.click(screen.getByRole('button', { name: 'Restore 1 Store stocktake products' }));

    await waitFor(() => expect(mockRecoveryRpc).toHaveBeenCalledWith('restore_store_inventory_20261206'));
    expect(screen.queryByRole('button', { name: 'Restore 1 Store stocktake products' })).not.toBeInTheDocument();
  });

  it('shows stock value at cost (not retail) and flags items missing a cost price', () => {
    mockUseCollection.mockReturnValue({
      data: [
        { id: 'a', name: 'Costed Widget', unit: 'STORE', category: 'Other', price: 200, costPrice: 100, stockLevel: 5, minStock: 1 },
        { id: 'b', name: 'Uncosted Widget', unit: 'STORE', category: 'Other', price: 300, stockLevel: 2, minStock: 1 },
      ],
      loading: false,
    });

    render(<InventoryCatalogue />);

    expect(screen.getByText(/Stock Value \(at Cost\)/i)).toBeInTheDocument();
    expect(screen.getAllByText(/KES 500\.00/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/KES 1,600/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/1 items missing cost price/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/50%/)).toBeInTheDocument();
    expect(screen.getByText(/Based on 1 costed items/i)).toBeInTheDocument();
  });
});
