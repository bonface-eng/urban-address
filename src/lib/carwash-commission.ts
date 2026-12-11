/** Pure mirror of the paid-order commission arithmetic in migration 28. */
export type CarwashCommissionInput = {
  lineItemId: string;
  serviceName: string;
  price: number;
  quantity?: number;
  ratePercent: number;
};

export type CarwashCommissionLine = CarwashCommissionInput & {
  baseAmount: number;
  commissionAmount: number;
};

const toCents = (amount: number) => Math.round((Number.isFinite(amount) ? amount : 0) * 100);
const fromCents = (amount: number) => amount / 100;

/** Discount is allocated proportionally across service lines; extra charges do not increase commission. */
export function calculateCarwashCommissions(
  lines: CarwashCommissionInput[],
  amountPaid: number,
): { lines: CarwashCommissionLine[]; total: number } {
  const normalized = lines.map(line => ({
    ...line,
    price: Math.max(0, Number.isFinite(line.price) ? line.price : 0),
    quantity: Math.max(0, Number.isFinite(line.quantity) ? line.quantity ?? 1 : 1),
    ratePercent: Math.min(100, Math.max(0, Number.isFinite(line.ratePercent) ? line.ratePercent : 0)),
  }));
  const grossCents = normalized.reduce((sum, line) => sum + toCents(line.price * line.quantity), 0);
  const eligibleCents = Math.min(Math.max(toCents(amountPaid), 0), grossCents);
  const calculated = normalized.map(line => {
    const lineCents = toCents(line.price * line.quantity);
    const baseCents = grossCents > 0 ? Math.round(lineCents * eligibleCents / grossCents) : 0;
    const commissionCents = Math.round(baseCents * line.ratePercent / 100);
    return { ...line, baseAmount: fromCents(baseCents), commissionAmount: fromCents(commissionCents) };
  });
  return { lines: calculated, total: fromCents(calculated.reduce((sum, line) => sum + toCents(line.commissionAmount), 0)) };
}
