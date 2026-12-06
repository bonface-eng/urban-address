import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ReceiptPreview } from './receipt-preview';
import { generateReceiptTxt } from '@/lib/receipt-utils';

vi.mock('@/hooks/use-receipt-settings', () => ({
  useReceiptSettings: () => ({
    settings: {
      storeHeader: 'URBAN AUTO EXPRESS',
      branchName: 'NAKA CENTER BRANCH',
      location: 'NAKURU, KENYA',
      phone: '0711111111',
      paybill: '222111',
      accountNo: '038',
      legalEntityName: 'URBAN AUTO EXPRESS LTD',
      footerNote: 'THANK YOU FOR YOUR PATRONAGE',
      footerTagline: ''
    }
  })
}));

describe('Thermal Receipt Formatting', () => {
  const normalSale = {
    id: 'TEST-123',
    total: 1500,
    type: 'STORE',
    status: 'PAID',
    cashierName: 'Sarah Kimani',
    paymentMethod: 'CASH',
    discount: 0,
    items: [{ name: 'Oil Filter C-110', price: 1500, quantity: 1 }]
  };

  const saleWithDiscount = {
    id: 'TEST-DISC-456',
    total: 1300,
    subtotal: 1550,
    discount: 250,
    type: 'STORE',
    status: 'PAID',
    cashierName: 'Sarah Kimani',
    paymentMethod: 'M-PESA',
    paymentRef: 'QHD8372841',
    items: [
      { name: 'Synthetic Oil 4L', price: 1550, quantity: 1 }
    ]
  };

  const loungeOrderWithTable = {
    id: 'TEST-LNG-789',
    total: 2400,
    type: 'LOUNGE',
    status: 'PAID',
    cashierName: 'Kevin Omondi',
    tableNumber: 'Table 04',
    items: [{ name: 'Ribeye Steak', price: 1200, quantity: 2 }]
  };

  const unpaidQuote = {
    id: 'TEST-QTE-001',
    total: 3500,
    type: 'CARWASH',
    status: 'PENDING',
    cashierName: 'Alex Maina',
    attendantName: 'James Mwangi',
    plateNumber: 'KDA 123X',
    vehicleMake: 'Toyota',
    vehicleModel: 'Axio',
    items: [{ name: 'Underwash & Body Gloss', price: 3500, quantity: 1 }]
  };

  it('renders normal cash sale with authentic thermal structure and correct paybill details', () => {
    render(<ReceiptPreview data={normalSale} />);
    expect(screen.getAllByText(/-- PAID RECEIPT --/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/URBAN AUTO EXPRESS/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/NAKA CENTER BRANCH/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/PAYBILL: 222111 ACC: 035/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/TEL: 0789622622/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/SALES RECEIPT/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Oil Filter C-110/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/KES 1,500/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/STATUS: \*\*\* PAID \*\*\*/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/URBAN AUTO EXPRESS LTD/i).length).toBeGreaterThan(0);

    // Omit subtotal and discount lines when there is no discount
    expect(screen.queryByText(/^SUBTOTAL$/i)).toBeNull();
    expect(screen.queryByText(/^DISCOUNT$/i)).toBeNull();
  });

  it('renders discount and subtotal lines ONLY when a discount exists', () => {
    render(<ReceiptPreview data={saleWithDiscount} />);
    expect(screen.getAllByText(/SUBTOTAL/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/DISCOUNT/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/KES 1,300/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/M-PESA \(QHD8372841\)/i).length).toBeGreaterThan(0);
  });

  it('renders table number only for restaurant/lounge orders', () => {
    const { rerender } = render(<ReceiptPreview data={loungeOrderWithTable} />);
    expect(screen.getAllByText(/Table 04/i).length).toBeGreaterThan(0);

    rerender(<ReceiptPreview data={normalSale} />);
    expect(screen.queryByText(/TABLE/i)).toBeNull();
  });

  it('renders quotation status properly for unpaid quotes and never displays PAID', () => {
    render(<ReceiptPreview data={unpaidQuote} />);
    expect(screen.getAllByText(/-- SERVICE QUOTATION --/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/STATUS: \*\*\* QUOTATION - NOT A RECEIPT \*\*\*/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/KDA 123X/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/James Mwangi/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/STATUS: \*\*\* PAID \*\*\*/i)).toBeNull();
  });

  it('generates consistent TXT receipts matching the 3 test cases exactly', () => {
    const txt1 = generateReceiptTxt(normalSale);
    expect(txt1).toContain('-- PAID RECEIPT --');
    expect(txt1).toContain('PAYBILL: 222111 ACC: 035');
    expect(txt1).toContain('TEL: 0789622622');
    expect(txt1).toContain('GRAND TOTAL');
    expect(txt1).not.toContain('SUBTOTAL');
    expect(txt1).not.toContain('DISCOUNT');
    expect(txt1).toContain('STATUS: *** PAID ***');

    const txt2 = generateReceiptTxt(saleWithDiscount);
    expect(txt2).toContain('SUBTOTAL');
    expect(txt2).toContain('DISCOUNT');
    expect(txt2).toContain('-KES 250');
    expect(txt2).toContain('GRAND TOTAL');
    expect(txt2).toContain('PAYMENT: M-PESA (REF: QHD8372841)');

    const txt3 = generateReceiptTxt(loungeOrderWithTable);
    expect(txt3).toContain('TABLE  : Table 04');
    expect(txt3).toContain('GRAND TOTAL');
    expect(txt3).toContain('STATUS: *** PAID ***');
    expect(txt3).toContain('PAYBILL: 222111 ACC: 038');
  });

  it('uses the correct account and canonical business phone for each service receipt', () => {
    const loungeTxt = generateReceiptTxt({ ...loungeOrderWithTable, type: 'LOUNGE' }, { phone: '0700000000', accountNo: '035' });
    const carwashTxt = generateReceiptTxt({ ...unpaidQuote, type: 'CARWASH' }, { phone: '0700000000', accountNo: '038' });
    expect(loungeTxt).toContain('PAYBILL: 222111 ACC: 038');
    expect(carwashTxt).toContain('PAYBILL: 222111 ACC: 035');
    expect(loungeTxt).toContain('TEL: 0789622622');
    expect(carwashTxt).toContain('TEL: 0789622622');
  });
});
