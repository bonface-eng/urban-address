# PHASE 1: ANALYSIS FINDINGS
## Urban Address Staff Workspace Sidebar - Rahab Mwangi, Ruth Wainaina, Baraka Tests

### Repository State
- **Branch**: main at a42b402
- **All a42b402 fixes verified present**: use-feature-access one-time fetches, use-profile profiles.id resolution, use-collection/use-doc error preservation, CASHIER_CARWASH defaults
- **Working tree**: Clean, no uncommitted changes

### Target Accounts Diagnostic Inferences
(Actual live DB data needed for verification - see trace-accounts.sql queries)

#### 1. Rahab Mwangi
**Recovery file evidence** (supabase/_archive/20261209_staff_pos_checkout_authorization_repair_v2.sql):
- "Rahab Mwangi and Ruth Wainaina's active CASHIER profiles"
- "Rahab and Ruth are active CASHIERs with CARWASH access and orders.create"
- "but neither has carwash.queue edit"

**Code resolution path** (if CASHIER + CARWASH assignedUnits):
- `effectiveRoleKey('CASHIER', ['CARWASH'])` → `'CASHIER_CARWASH'`
- `ROLE_DEFAULTS.CASHIER_CARWASH` has: `carwash.attendant_performance: 'manage'`
- `ROLE_DEFAULTS.CASHIER` (no CARWASH) has NO carwash features
- **Expected sidebar**: Dashboard, Settings, POS, KDS, Sales History, Customers, Petty Cash Finance + Car Wash: Attendant Performance, Commissions, Commission Rates, Commission Payouts

**Three likely failure points** (ranked by code analysis):
- **A. assigned_units missing 'CARWASH'**: effectiveRoleKey falls back to 'CASHIER', no carwash features
- **B. role not recognized**: e.g. role=null, role='', role='STAFF', role='CLIENT' → resolvedRole='CLIENT' → zero staff features
- **C. profile not linked by profiles.id**: use-profile.ts primary lookup fails, fallback uid only if profileRows empty, then resolvedRole='CLIENT'

#### 2. Ruth Wainaina
**Identical evidence** to Rahab Mwangi (same recovery file wording)
**Same three failure points** apply

#### 3. Baraka Tests (gacks8013@gmail.com)
- No recovery file references
- Unknown role/assignedUnits
- **Requires live DB lookup**: query auth.users by email gacks8013@gmail.com, then profiles

### Root Cause Hypothesis (most likely combination)
Based on evidence ranking and the original bug report ("features appear then disappear"):

**Primary: assigned_units does not contain 'CARWASH' for both CASHIER profiles**
- Recovery files say "CARWASH access" but this may mean conceptual access, not the assigned_units array
- Code: `effectiveRoleKey(role, assignedUnits)` requires `assignedUnits || []).some(u => String(u).toUpperCase() === 'CARWASH')`
- If assigned_units is [] or ['LOUNGE'] → effectiveRoleKey = 'CASHIER' → no carwash features in ROLE_DEFAULTS

**Secondary: role may need normalisation**
- Code does `String(role).trim().toUpperCase()`, so case/whitespace handled
- But if role is null → effectiveRoleKey returns upperCase('') = '' → not 'CASHIER' → falls through
- If role is some unexpected value → may not match any defaults

**Tertiary: profile not linked by profiles.id**
- use-profile.ts primary lookup: `profiles.id = user.id` (Supabase auth UUID)
- Fallback to uid only when primary returns no match
- If both fail → resolvedRole = 'CLIENT' → no workspace features
- This matches the original bug pattern: features disappear because profile lookup fails

### Phase 1 Proposed Change Plan
**Target**: Fix assigned_units and role for Rahab Mwangi and Ruth Wainaina profiles
**Data changes** (to be confirmed by live DB diagnostic):

1. **Profile role normalisation**: Ensure role = 'CASHIER' (uppercase, trimmed) for both profiles
   - `UPDATE public.profiles SET role = 'CASHIER' WHERE display_name IN ('Rahab Mwangi', 'Ruth Wainaina') AND role IS DISTINCT FROM 'CASHIER'`
   - Guarded WHERE to only update if actually different

2. **Assign CARWASH assigned_units**: Ensure assigned_units includes 'CARWASH'
   - `UPDATE public.profiles SET assigned_units = array['CARWASH'] WHERE display_name IN ('Rahab Mwangi', 'Ruth Wainaina')`
   - But must preserve any existing units: `assigned_units = COALESCE(array_cat(assigned_units, array['CARWASH']), array['CARWASH'])`
   - Actually safer: `assigned_units = array['CARWASH']` if currently empty, or append if non-empty

3. **Ensure profile linked by id**: Verify profiles.id matches auth.users.id
   - If not linked, this cannot be fixed by data migration alone (requires auth profile creation)
   - Migration will check and report if id mismatch exists

4. **Add feature_access_defaults for CASHIER_CARWASH** (if missing from table)
   - INSERT ... ON CONFLICT DO NOTHING for role='CASHIER_CARWASH' and all carwash features
   - Following pattern of existing seeds

5. **Clean feature_access_overrides** (if present and revoking features)
   - Delete overrides for these users that set carwash features to 'none'
   - Or correct user_id if wrong

**Migration approach**: 
- BEGIN; ... COMMIT; transaction-wrapped
- Idempotent: ON CONFLICT, guarded WHERE, INSERT ... ON CONFLICT DO NOTHING
- Snapshot affected rows to backup tables before changing
- Identify users by UUID from diagnostic output (not name pattern)
- Rollback file restores from backup

### Other Accounts with Same Defect
- Query needed: `SELECT display_name, role, assigned_units, status, approval_status FROM public.profiles WHERE role ILIKE '%cashier%' AND (assigned_units IS NULL OR cardinality(assigned_units) = 0 OR NOT (assigned_units && array['CARWASH']));`
- From recovery files, likely only Rahab and Ruth have this specific issue
- Baraka Tests unknown until DB lookup

### Approval Requested
Presenting Phase 1 findings for approval before Phase 2 migration creation. I request approval to proceed with the migration that:
1. Normalises role to 'CASHIER' for Rahab Mwangi and Ruth Wainaina
2. Ensures assigned_units contains 'CARWASH' for both profiles
3. Adds feature_access_defaults rows for CASHIER_CARWASH if missing
4. Cleans any bad overrides
5. Saves before/after snapshots to backup tables
6. Includes rollback file

**Please approve or request changes to the Phase 1 plan.** Once approved, I will create the migration file and rollback file.