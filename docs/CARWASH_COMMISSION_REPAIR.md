# Car Wash commission workflow repair

## Root cause

Commission amounts were calculated by the Car Wash POS and written directly to
`carwash_jobs`. Gateway payments used a separate `markOrderPaid` path that also
created jobs, so the two payment paths did not share an authoritative calculation
or duplicate-prevention rule. Customer bookings could also create a job carrying
a commission before the order was paid. The attendant and payroll views then
summed every job regardless of whether service was completed.

## New workflow

Migration `20261210000028_restore_paid_carwash_commissions.sql` adds a database
trigger on paid Car Wash orders. It creates or finalizes the linked job and
calculates each line from the configured service catalog rate (`carwash_services`
or Car Wash `inventory`). It ignores browser-supplied commission amounts. A
catalog item with no verifiable rate earns zero pending policy review; no rate is
invented. Duplicate payment callbacks do not re-rate a paid order. Writes that
try to set a job commission from the browser are rejected by a database trigger.
Each new commission is marked verified only when the order has a configured
catalog rate for every line and its attendant ID resolves to an attendant
profile. Reports exclude legacy or unverified rows until they are reconciled.
Finalization and refund reversals also write rows to `audit_logs` with the order,
attendant, amount, verification outcome, and reversal reason.

Commissionable base uses the paid transaction total up to the service line
subtotal. Discounts reduce the line commission proportionally; tax and amounts
above the service subtotal do not increase it. PostgreSQL `numeric` arithmetic
rounds the resulting KES value to two decimal places. The existing schema assigns
one attendant per order; shared allocation across several attendants is not
defined and is not fabricated.

The schema also contains a legacy `commission_night_shift` field and global
standard/night-shift values, but it does not define the night hours or whether
those values are percentages or flat KES amounts. The repaired engine uses the
explicit per-service percentage and leaves that unresolved policy unchanged.

Attendant and payroll summaries now include completed jobs only. Pending bookings
start with zero commission, and M-Pesa finalization no longer creates a second
job outside the database workflow. Refunded or cancelled orders record a separate
commission reversal; partial reversals scale with the cumulative refunded amount.

## Historical data

No production database was queried or modified during this repair. Run
`supabase/manual-repairs/carwash_commission_historical_audit.sql` as a read-only
review before considering any historical repair. It reports paid orders with
missing or duplicate jobs, unassigned attendants, unrecognized catalog items,
unverified rows, and positive commissions attached to non-paid/missing orders.
Current catalog rates do not prove historical rates; review source records and
payout history before any manual adjustment. The migration does not backfill or
rewrite old financial rows.

## Limits

Existing payout vouchers are printable records, not a commission-payment ledger;
this change does not claim they were paid. Full and partial refunds record a
separate reversal amount against the original commission, proportional to the
refunded amount, so earned and reversed values remain visible. Multi-attendant
sharing has no sufficiently clear existing policy in the schema and is not
fabricated. Historical records still require finance review before any ledger
change. No existing workflow records commission approval or payment state, so
this repair reports verified net earnings and does not label vouchers as paid.
