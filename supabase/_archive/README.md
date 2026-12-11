# Archived Manual Repair SQL Scripts

The files in this archive were superseded by forward-only checked-in migrations or kept solely for rollback/historical audit reference. Do not run them in the production migration chain.

| Archived Path | Original Path | Replaced By | Reason |
|---|---|---|---|
| `manual-repairs/20261209_staff_pos_checkout_authorization_repair.sql` | `supabase/manual-repairs/20261209_staff_pos_checkout_authorization_repair.sql` | `supabase/migrations/20261209000025_fix_vehicle_pos_checkout_rls.sql` (via `v2`) | Superseded first-draft RLS policy repair script; `v2` fixed the vehicle upsert denial and migration `25` became the authoritative migration. |
| `manual-repairs/20261209_staff_pos_checkout_authorization_repair_v2.sql` | `supabase/manual-repairs/20261209_staff_pos_checkout_authorization_repair_v2.sql` | `supabase/migrations/20261209000025_fix_vehicle_pos_checkout_rls.sql` | Superseded as an execution script once migration `25` was applied; retained here solely because `supabase/manual-repairs/urban-address-production-recovery/README.md` references its rollback SQL section. |
