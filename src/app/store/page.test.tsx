
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import StorePOS from './page';
import { mockUseCollection } from '@/test/setup';

describe('Store POS Station Logic', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, '', '/store');
  });
  it('keeps Store and Auto Accessories products in separate catalogs', () => {
    const mockProducts = [
      { id: 's1', name: 'Oto Degreaser', category: 'Car Care', department: 'STORE', unit: 'STORE', price: 4500, stockLevel: 10 },
      { id: 's2', name: 'Afia 500ml', category: 'Beverages', department: 'STORE', unit: 'STORE', price: 500, stockLevel: 50 },
      { id: 'a1', name: 'Auto Only Test Item', category: 'Car Care', department: 'AUTO_ACCESSORIES', unit: 'STORE', price: 4500, stockLevel: 10 }
    ];
    
    mockUseCollection.mockReturnValue({ data: mockProducts, loading: false, error: null });
    render(<StorePOS />);

    expect(screen.getByText(/Afia 500ml/i)).toBeInTheDocument();
    expect(screen.getByText(/Oto Degreaser/i)).toBeInTheDocument();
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
     mockUseCollection.mockReturnValue({ data: mockProducts, loading: false, error: null });
     render(<StorePOS />);

     fireEvent.click(screen.getByText(/Item/i));
     
     await waitFor(() => {
       const plusBtn = screen.getByRole('button', { name: /Increase Item quantity/i });
       fireEvent.click(plusBtn);
     });

     expect(screen.getAllByText(/KES 200/i).length).toBeGreaterThan(0);
  });
});
