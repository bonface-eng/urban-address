import { describe, expect, it } from 'vitest';
import { DEFAULT_RECEIPT_SETTINGS, normalizeReceiptSettings } from './use-receipt-settings';

describe('receipt settings business defaults', () => {
  it('normalizes legacy shared receipt settings to the required account numbers and phone', () => {
    const settings = normalizeReceiptSettings({ phone: '+254 700 000 000', accountNo: '038', loungeAccountNo: '035' });
    expect(settings.phone).toBe('0789622622');
    expect(settings.accountNo).toBe('035');
    expect(settings.loungeAccountNo).toBe('038');
  });

  it('defaults to Store and Car Wash 035 and Lounge 038', () => {
    expect(DEFAULT_RECEIPT_SETTINGS.accountNo).toBe('035');
    expect(DEFAULT_RECEIPT_SETTINGS.loungeAccountNo).toBe('038');
  });
});
