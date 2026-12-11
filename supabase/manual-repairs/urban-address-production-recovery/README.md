# Urban Address production recovery package

## Verified production state

- Project reference: `ebcztrtyvswmeyswaslq` (matched the repository production URL).
- The actual identity table is `public.profiles`; `public.staff_profiles` does not exist.
- A read-only audit found all current Auth users linked 1:1 to `profiles`; no profile/Auth orphans were present. The request's baseline was 28 users. During this investigation the live count became 29, with a new audited pending Cashier access request under the display name “Rahab Mwangi”. The original active Cashier profile remains present. Do not merge or delete the separate pending request without identity confirmation.
- The fixed primary administrator had `is_primary_super_admin() = true`, but `is_staff() = false`, `is_admin() = false`, and `is_super_admin() = false` without the daily OTP. `profiles_select` grants roster visibility through `is_staff() AND NOT is_kitchen()`, so the primary administrator saw only their own profile. Migration `20261209000026` fixes this while requiring a full authenticated (non-terminal) session.
- The management delete action had a destructive branch based on a count query containing `orders.user_id`, a column absent from the verified orders schema. Query errors were ignored, so a cashier with orders could incorrectly fall through to deleting the profile/Auth identity. Nine `USER_HARD_DELETED` audit events exist, but they do not store the target Auth ID or role; the audit is insufficient to prove which targets were staff. The action now archives all profiles, retains role/branch/unit/PIN/device/admin relationships, and never deletes Auth users.
- `is_staff()` also failed to reject disabled, deleted, or pending staff when an old access token remained valid. Migration `20261209000027` now requires an active, enabled, approved/legacy staff profile while retaining terminal-session behavior.
- No verified staff backup/export was available in this workspace or database connection. No staff/Auth data was changed or fabricated. The current Auth/Profile totals are not proof of the pre-incident population beyond the supplied count.
- Existing staff audit, navigation, PIN, and terminal association tables contain records. Rahab has a PIN association; Ruth currently has none. No PIN or branch data was reconstructed from assumptions.
- The verified business schema has `orders`, `order_items`, `inventory`, `carwash_jobs`, and `vehicles`; payment state is on orders. There are no `sales`, `sale_items`, or `payments` tables. M-Pesa initiation/callback is implemented in server routes and callback verification must remain authoritative.

## Execution status

- `20261209000025_fix_vehicle_pos_checkout_rls.sql` was previously applied to production and validated against Rahab and Ruth's authenticated claims.
- `20261209000026_fix_primary_super_admin_staff_visibility.sql` was applied in a transaction. Before commit, authenticated-claim checks confirmed the primary administrator saw all 29 profiles and both Cashiers still had `is_admin() = false`, order-create permission, and no Car Wash queue-edit permission.
- `20261209000027_require_active_staff_identity.sql` was applied in a transaction. Post-checks confirmed all 29 profiles visible to the primary admin and active cashiers, and only the pending request's own profile visible under that pending identity.
- `01`, `03`–`08` are read-only investigation/validation scripts. `02` is the guarded authorization repair for a separately provisioned project. `09` rolls back only migration 27 while retaining migration 26.
- No full historical recovery was necessary for current profile links, and no backup restore was attempted. Supabase backup inventory/restore is not available through the connected PostgreSQL role/tooling here; the project owner must confirm available PITR/snapshots in Supabase Dashboard.

## Run order

1. Run `01_staff_data_recovery.sql` and retain the result as the recovery baseline.
2. Run `03`–`07` to inspect actual schema, policies, triggers, payment state, and Realtime publication membership.
3. On a separate project only, apply `02_staff_authorization_repair.sql` after verifying the immutable primary profile, then run `08` with authenticated API checks.
4. Use `09_rollback_instructions.sql` only to revert migration 27 while retaining migration 26. To undo the vehicle change, use the rollback section in `supabase/_archive/manual-repairs/20261209_staff_pos_checkout_authorization_repair_v2.sql`.

## Remaining production work

POS checkout is not yet transaction-safe. The compatibility transaction and write-batch layers send sequential PostgREST requests; they are not database transactions. No complete authenticated Car Wash/Store/Lounge checkout integration test was run. Schema-specific atomic RPCs, inventory concurrency checks, and role-based end-to-end tests in staging remain required. Do not mark orders paid from a cashier-entered M-Pesa reference; only verified provider callbacks may do so. The Car Wash quick-reconcile action now records the reference and leaves the order pending.
