# Urban Address POS access and integrity audit

All SQL files in this package are read-only diagnostics. No production role, transaction, payment, inventory, trigger, or policy data is changed by these scripts. Run against a verified backup or read-only connection first. Previous project checks found no backup inventory available via the connected tooling; confirm a Supabase recovery point before any future production data repair.

## Verified schema and design

- Staff identity and role are stored on `public.profiles` (`id` links to `auth.users.id`; role permission definitions are global in `public.role_permissions`). There is no per-user role-assignment table.
- Staff provisioning via `adminCreateUser` intentionally creates `role=CLIENT`, `account_type=STAFF`, `approval_status=pending`, and stores the selected role/unit in `requested_role`/`requested_units`. `decide_staff_access` is the approval step that assigns the final role and units. Pending access must not be described as a fully provisioned cashier account.
- Supported roles are generic `CASHIER`, `ATTENDANT`, `STOREKEEPER`, `KITCHEN`, `MANAGER`, `SUPERVISOR`, `ADMIN`, `SUPER_ADMIN`. There are no distinct Lounge Cashier or Lounge Attendant role records; the current model scopes generic roles with `assigned_units` and global role-permission mappings.
- POS transactions are in `orders`, line items in `order_items`, stock in `inventory`, and Car Wash operations in `carwash_jobs`. The `trg_sync_order_items` trigger synchronizes `orders.items` to `order_items`; avoid adding a second line-item writer without first validating this trigger. There are no `sales`, `sale_items`, or `payments` tables in the verified schema.
- Orders are published through Supabase Realtime and the POS feeds use the existing collection subscription layer. Lounge also has a READY-transition listener with per-order notification de-duplication.

## Changes in this delivery

The client role baseline and navigation now derive POS route visibility from both role and assigned unit. CASHIER sees only the POS module(s) assigned in `profiles.assigned_units`; STOREKEEPER can see Store when assigned; ATTENDANT sees Car Wash operations, not the Car Wash cashier terminal; KITCHEN remains on KDS. Database authorization remains authoritative. No production SQL was executed for this delivery and no existing account was modified.

## Run order

1. Establish and record a recoverable backup/PITR point.
2. Run `01`–`07` read-only with a read-only DB connection; inspect all candidate rows before any action.
3. Run `08` after an authorized staging test; it reports role/unit permission gaps.
4. No duplicate remediation or role correction SQL is provided as an automatic write because a desired role requires authoritative approval data, and duplicate-looking purchases cannot safely be inferred from amount/time alone.
5. Use `09` for code rollback guidance. Database rollback is not applicable because this delivery adds no migration.

## Known limits

`WriteBatch` in the client adapter executes sequential PostgREST requests and is not atomic. Stable idempotency keys, atomic cash checkout RPCs, and stock row locking are not yet implemented across all three POS modules. Verified M-Pesa callbacks use the existing server workflow; a cashier-entered reference remains pending until provider confirmation. Authenticated role-specific staging checkout, retry, and concurrency tests are required before claiming full acceptance. Historical duplicates require financial/stock reconciliation and must not be deleted or reversed solely from this report.
