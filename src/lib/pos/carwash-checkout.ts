export type CarwashJobType = 'VEHICLE' | 'CARPET';

export function canStartCarwashCheckout(input: {
  jobType: CarwashJobType;
  plateNumber: string;
  cartCount: number;
  isProcessing: boolean;
  hasCashier: boolean;
}): boolean {
  return input.cartCount > 0 &&
    !input.isProcessing &&
    input.hasCashier &&
    (input.jobType === 'CARPET' || Boolean(input.plateNumber.trim()));
}
