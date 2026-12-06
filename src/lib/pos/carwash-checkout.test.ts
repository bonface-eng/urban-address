import { describe, expect, it } from 'vitest';
import { canStartCarwashCheckout } from './carwash-checkout';

const ready = {
  plateNumber: '',
  cartCount: 1,
  isProcessing: false,
  hasCashier: true,
};

describe('Car Wash checkout readiness', () => {
  it('allows carpet services to proceed without a vehicle plate', () => {
    expect(canStartCarwashCheckout({ ...ready, jobType: 'CARPET' })).toBe(true);
  });

  it('requires a plate for vehicle jobs', () => {
    expect(canStartCarwashCheckout({ ...ready, jobType: 'VEHICLE' })).toBe(false);
    expect(canStartCarwashCheckout({ ...ready, jobType: 'VEHICLE', plateNumber: 'KDA 123A' })).toBe(true);
  });

  it('keeps checkout disabled for an empty cart, missing cashier, or active submission', () => {
    expect(canStartCarwashCheckout({ ...ready, jobType: 'CARPET', cartCount: 0 })).toBe(false);
    expect(canStartCarwashCheckout({ ...ready, jobType: 'CARPET', hasCashier: false })).toBe(false);
    expect(canStartCarwashCheckout({ ...ready, jobType: 'CARPET', isProcessing: true })).toBe(false);
  });
});
