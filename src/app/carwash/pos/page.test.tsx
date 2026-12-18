import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CAR_WASH_SERVICES } from '@/data/carWashServices';
import { mockUseCollection } from '@/test/setup';

const mockBatchSet = vi.fn();
const mockBatchUpdate = vi.fn();
const mockBatchDelete = vi.fn();
const mockBatchCommit = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/db', () => ({
  getAuth: () => ({ currentUser: { uid: 'cashier-1' } }),
  collection: (_db: any, ...segments: string[]) => ({ path: segments.join('/') }),
  doc: (_dbOrCol: any, ...segments: string[]) => ({
    id: segments[segments.length - 1] || 'generated-order-id',
    path: segments.join('/') || 'orders/generated-order-id',
  }),
  query: (...args: any[]) => args,
  where: (...args: any[]) => args,
  orderBy: (...args: any[]) => args,
  limit: (...args: any[]) => args,
  getDoc: vi.fn().mockResolvedValue({ exists: () => false }),
  updateDoc: vi.fn(),
  increment: (n: number) => n,
  writeBatch: () => ({
    set: mockBatchSet,
    update: mockBatchUpdate,
    delete: mockBatchDelete,
    commit: mockBatchCommit,
  }),
}));

vi.mock('@/hooks/use-terminal', () => ({
  useTerminal: () => ({
    activeTerminal: { id: 'term-1', name: 'Bay 1' },
    activeCashier: { uid: 'cashier-1', displayName: 'Jane Cashier', activeBranchId: 'branch-1' },
    activeRegisterSession: { id: 'reg-1' },
  }),
}));

vi.mock('@/lib/hardware-service', () => ({
  HardwareService: { printReceipt: vi.fn().mockResolvedValue({ success: true }) },
}));

vi.mock('@/hooks/use-barcode-scanner', () => ({
  useBarcodeScanner: vi.fn(),
}));

vi.mock('@/components/pos/customer-lookup', () => ({
  CustomerLookup: () => <div data-testid="customer-lookup">Customer Lookup</div>,
}));

vi.mock('@/components/pos/payment-view', () => ({
  PaymentView: ({ total, onComplete }: { total: number; onComplete: (m: 'CASH' | 'MOBILE') => void }) => (
    <div data-testid="payment-view">
      <span>Pay {total}</span>
      <button type="button" onClick={() => onComplete('CASH')}>
        Complete Cash Sale
      </button>
    </div>
  ),
}));

vi.mock('@/components/pos/receipt-preview', () => ({
  ReceiptPreview: ({ data }: { data: any }) => (
    <div data-testid="receipt-preview">Receipt {data?.total}</div>
  ),
}));

import CarwashPOS from './page';

describe('CarwashPOS end-to-end flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mockUseCollection.mockReturnValue({ data: [], loading: false, error: null });

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        services: [
          ...CAR_WASH_SERVICES,
          {
            id: 'inactive-service',
            name: 'Hidden Inactive Wash',
            category: 'Wash',
            pricingType: 'fixed',
            price: 999,
            currency: 'KES',
            isActive: false,
            sortOrder: 999,
          },
        ],
      }),
    }) as any;
  });

  it('loads only active services, handles fixed/SUV/range/tier pricing, computes total, and saves checkout', async () => {
    render(<CarwashPOS />);

    // Wait for services to load
    await waitFor(() => {
      expect(screen.getByText('Normal Wash')).toBeInTheDocument();
    });

    // Inactive service must not appear
    expect(screen.queryByText('Hidden Inactive Wash')).not.toBeInTheDocument();

    // Entry card elements are visible and accessible
    expect(screen.getByRole('heading', { name: /Carwash POS Entry/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recall Bill/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Vehicle/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Carpet/i })).toBeInTheDocument();

    // Enter plate number
    fireEvent.change(screen.getByLabelText(/Plate Number/i), { target: { value: 'KDA 123X' } });

    // 1. Add fixed service: Exterior Wash (KES 200)
    fireEvent.click(screen.getByRole('button', { name: /Exterior Wash/i }));

    fireEvent.click(screen.getByRole('tab', { name: /Carpet/i }));
    expect(screen.getByRole('tab', { name: /Vehicle/i })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Carpet/i })).toHaveAttribute('aria-selected', 'false');

    // 2. Switch to SUV and add Normal Wash (KES 400)
    fireEvent.click(screen.getByRole('button', { name: /^SUV$/i }));
    const normalWashBtn = screen
      .getAllByRole('button', { name: /^Normal Wash\b/i })
      .find((el) => !el.textContent?.includes('(SUV)'))!;
    fireEvent.click(normalWashBtn);

    // 3. Add range service: Roof Cleaning (1,000 - 1,500), test invalid then valid 1,250
    fireEvent.click(screen.getByRole('button', { name: /Roof Cleaning/i }));
    const rangeInput = screen.getByLabelText(/Final Price/i);
    fireEvent.change(rangeInput, { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: /Add to Cart/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/between KES 1,000 and KES 1,500/i);

    fireEvent.change(rangeInput, { target: { value: '1250' } });
    fireEvent.click(screen.getByRole('button', { name: /Add to Cart/i }));

    // 4. Add tier service: Watermark Removal -> Option 2 (KES 2,000)
    fireEvent.click(screen.getByRole('button', { name: /Watermark Removal/i }));
    fireEvent.click(screen.getByRole('button', { name: /Option 2/i }));

    // Running total = 200 + 400 + 1250 + 2000 = KES 3,850
    expect(screen.getAllByText(/KES 3,850/i).length).toBeGreaterThan(0);

    // Increase Exterior Wash quantity by 1 (+200 => KES 4,050) then decrease back (-200 => KES 3,850)
    fireEvent.click(screen.getByRole('button', { name: /Increase Exterior Wash quantity/i }));
    expect(screen.getAllByText(/KES 4,050/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Decrease Exterior Wash quantity/i }));
    expect(screen.getAllByText(/KES 3,850/i).length).toBeGreaterThan(0);

    // Checkout -> Complete Cash Sale
    fireEvent.click(screen.getByRole('button', { name: /Checkout/i }));
    fireEvent.click(screen.getByRole('button', { name: /Complete Cash Sale/i }));

    await waitFor(() => {
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });

    // Verify order saved with price at time of sale
    const savedOrderCall = mockBatchSet.mock.calls.find((call) => call[1]?.type === 'CARWASH' && call[1]?.status === 'PAID');
    expect(savedOrderCall).toBeTruthy();
    expect(savedOrderCall![1].total).toBe(3850);
    expect(savedOrderCall![1].plateNumber).toBe('KDA 123X');
    expect(savedOrderCall![1].items).toHaveLength(4);
    expect(savedOrderCall![1].items.map((i: any) => i.price)).toEqual([200, 400, 1250, 2000]);
  }, 15000);

  it('supports Hold Bill and Recall Bill without losing prices when catalog prices change', async () => {
    const heldOrder = {
      id: 'held-1',
      type: 'CARWASH',
      jobType: 'VEHICLE',
      status: 'PENDING',
      total: 300,
      plateNumber: 'KDC 777A',
      items: [{ productId: 'wash-normal', name: 'Normal Wash (Standard)', price: 300, quantity: 1, category: 'Wash', status: 'COMMITTED' }],
      timestamp: Date.now(),
    };
    (mockUseCollection as any).mockImplementation((q: any) => {
      const qStr = JSON.stringify(q || '');
      if (qStr.includes('held_bills')) {
        return { data: [heldOrder], loading: false, error: null };
      }
      return { data: [], loading: false, error: null };
    });

    // Suppose Normal Wash catalog price was later changed to 500
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        services: CAR_WASH_SERVICES.map((s) => (s.id === 'wash-normal' ? { ...s, price: 500 } : s)),
      }),
    } as Response);

    render(<CarwashPOS />);
    await waitFor(() => expect(screen.getByText('Exterior Wash')).toBeInTheDocument());

    // Recall existing bill -> historical line price (KES 300) is preserved!
    fireEvent.click(screen.getByRole('button', { name: /Recall Bill/i }));
    expect(screen.getByText('KDC 777A')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Open$/i }));
    expect(screen.getAllByText(/KES 300/i).length).toBeGreaterThan(0);

    // Now test Hold Bill on a new selection
    fireEvent.change(screen.getByLabelText(/Plate Number/i), { target: { value: 'KDB 999Z' } });
    fireEvent.click(screen.getByRole('button', { name: /Exterior Wash/i }));
    fireEvent.click(screen.getByRole('button', { name: /Hold/i }));

    await waitFor(() => {
      expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    });

    const heldCall = mockBatchSet.mock.calls.find((call) => call[1]?.status === 'PENDING');
    expect(heldCall).toBeTruthy();
    expect(heldCall![1].total).toBe(500); // 300 recalled + 200 added
    expect(heldCall![1].plateNumber).toBe('KDB 999Z');
    expect(heldCall![1].items[0].serviceType).toBe('vehicle');
  }, 15000);

  it('allows a carpet service to reach payment without a vehicle plate', async () => {
    mockUseCollection.mockReturnValue({
      data: [{ id: 'carpet-clean', name: 'Carpet Cleaning', category: 'Carpets and Rugs', unit: 'CARWASH', serviceType: 'carpet', price: 800, stockLevel: null }],
      loading: false,
      error: null,
    });

    render(<CarwashPOS />);
    await waitFor(() => expect(screen.getByText('Exterior Wash')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: /Carpet/i }));
    fireEvent.click(screen.getByRole('button', { name: /Carpet Cleaning/i }));

    const checkout = screen.getByRole('button', { name: /Checkout/i });
    await waitFor(() => expect(checkout).toBeEnabled());
    fireEvent.click(checkout);
    expect(screen.getByTestId('payment-view')).toBeInTheDocument();
  }, 15000);

  it('lists catalog carpet services only in Carpet mode and saves the line type', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        services: [
          ...CAR_WASH_SERVICES,
          {
            id: 'carpet-catalog-test',
            name: 'Carpet Shampoo Test',
            category: 'Carpets and Rugs',
            serviceType: 'carpet',
            pricingType: 'fixed',
            price: 800,
            currency: 'KES',
            isActive: true,
            sortOrder: 999,
          },
        ],
      }),
    } as Response);
    render(<CarwashPOS />);
    await waitFor(() => expect(screen.getByText('Normal Wash')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Carpet Shampoo Test/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Carpet/i }));
    const carpetService = await screen.findByRole('button', { name: /Carpet Shampoo Test/i });
    fireEvent.click(carpetService);
    fireEvent.click(screen.getByRole('button', { name: /Checkout/i }));
    fireEvent.click(screen.getByRole('button', { name: /Complete Cash Sale/i }));

    await waitFor(() => expect(mockBatchCommit).toHaveBeenCalledOnce());
    const savedOrder = mockBatchSet.mock.calls.find((call) => call[1]?.type === 'CARWASH' && call[1]?.status === 'PAID')?.[1];
    expect(savedOrder.items[0]).toMatchObject({ name: 'Carpet Shampoo Test', serviceType: 'carpet' });
  }, 15000);

  it('explains the vehicle plate requirement and enables checkout after an actual plate is entered', async () => {
    render(<CarwashPOS />);
    await waitFor(() => expect(screen.getByText('Exterior Wash')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Exterior Wash/i }));

    const checkout = screen.getByRole('button', { name: /Checkout/i });
    expect(checkout).toBeDisabled();
    expect(screen.getByText(/Enter the vehicle plate to enable checkout/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Plate Number/i), { target: { value: 'KDA 123X' } });
    expect(checkout).toBeEnabled();
    fireEvent.click(checkout);
    expect(screen.getByTestId('payment-view')).toBeInTheDocument();
  }, 15000);

  it('restores a selectable Motorbike vehicle type and checks out using the configured KES 100 service', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        services: [
          ...CAR_WASH_SERVICES,
          {
            id: 'motorbike-catalog-test',
            name: 'MOTORBIKE',
            category: 'Wash',
            serviceType: 'vehicle',
            pricingType: 'fixed',
            price: 100,
            currency: 'KES',
            isActive: true,
            sortOrder: 1002,
          },
        ],
      }),
    } as Response);

    render(<CarwashPOS />);
    await waitFor(() => expect(screen.getByText('Normal Wash')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^Motorbike$/i }));
    expect(screen.getByText(/Motorbike selected/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Normal Wash/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Plate Number/i), { target: { value: 'KMK 123A' } });
    fireEvent.click(await screen.findByRole('button', { name: /MOTORBIKE.*KES 100/i }));
    fireEvent.click(screen.getByRole('button', { name: /Checkout/i }));
    fireEvent.click(screen.getByRole('button', { name: /Complete Cash Sale/i }));

    await waitFor(() => expect(mockBatchCommit).toHaveBeenCalledOnce());
    const savedOrder = mockBatchSet.mock.calls.find(
      (call) => call[1]?.type === 'CARWASH' && call[1]?.status === 'PAID'
    )?.[1];

    expect(savedOrder).toMatchObject({
      jobType: 'VEHICLE',
      vehicleMake: 'MOTORBIKE',
      plateNumber: 'KMK 123A',
      total: 100,
    });
    expect(savedOrder.items[0]).toMatchObject({
      name: 'MOTORBIKE',
      price: 100,
      serviceType: 'vehicle',
    });
  }, 15000);

  it('shows the complete carpet catalogue in the separate Carpet Services mode', async () => {
    const carpetServices = Array.from({ length: 19 }, (_, index) => ({
      id: `carpet-service-${index + 1}`,
      name: `CARPET SERVICE ${index + 1}`,
      category: 'Carpets and Rugs',
      serviceType: 'carpet',
      pricingType: 'fixed',
      price: 400 + index * 50,
      currency: 'KES',
      isActive: true,
      sortOrder: 1001,
    }));

    vi.mocked(global.fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ services: [...CAR_WASH_SERVICES, ...carpetServices] }),
    } as Response);

    render(<CarwashPOS />);
    await waitFor(() => expect(screen.getByText('Normal Wash')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: /Carpet Services/i }));

    expect(await screen.findAllByRole('button', { name: /^CARPET SERVICE/i })).toHaveLength(19);
    expect(screen.getAllByText(/KES 400/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/KES 1,300/i).length).toBeGreaterThan(0);
  }, 15000);
});
