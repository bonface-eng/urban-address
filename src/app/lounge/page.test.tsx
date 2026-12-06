import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, it, expect } from 'vitest';
import LoungePOS from './page';
import { mockUseCollection } from '@/test/setup';

describe('Lounge POS Station Logic', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('renders table selection and category filters', () => {
    mockUseCollection.mockReturnValue({ data: [], loading: false, error: null });
    render(<LoungePOS />);

    expect(screen.getByText(/Drinks/i)).toBeInTheDocument();
    expect(screen.getByText(/Popular/i)).toBeInTheDocument();
  });

  it('adds items to cart and calculates total', async () => {
    mockUseCollection.mockReturnValue({
      data: [{ id: 'p1', name: 'Black Coffee', price: 250, unit: 'LOUNGE', category: 'Drinks', stockLevel: 100 }],
      loading: false,
      error: null,
    });
    render(<LoungePOS />);

    fireEvent.click(screen.getByText(/Black Coffee/i));
    await waitFor(() => {
      expect(screen.getAllByText(/KES 250/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Cart/i).length).toBeGreaterThan(0);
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
    mockUseCollection.mockReturnValue({
      data: [{ id: 'l1', name: 'Tea', category: 'Hot Drinks', unit: 'LOUNGE', price: 100, stockLevel: 10 }],
      loading: false,
      error: null,
    });
    render(<LoungePOS />);

    fireEvent.click(screen.getByText(/Tea/i));
    await waitFor(() => {
      fireEvent.click(screen.getByRole('button', { name: /Increase Tea quantity/i }));
    });

    expect(screen.getAllByText(/KES 200/i).length).toBeGreaterThan(0);
  });
});
