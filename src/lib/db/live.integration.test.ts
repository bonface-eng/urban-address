/**
 * LIVE integration test for the data-access layer (src/lib/db) against the real
 * Supabase project. Skipped unless RUN_LIVE_DB=1 and credentials are present.
 *
 *   $env:RUN_LIVE_DB=1; npx vitest run src/lib/db/live.integration.test.ts
 *
 * Creates a throwaway MANAGER user + rows and removes them afterwards.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

if (process.env.RUN_LIVE_DB === '1') {
  dotenv.config({ path: '.env', override: true });
  dotenv.config({ path: '.env.local', override: true });
}

const live =
  process.env.RUN_LIVE_DB === '1' &&
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.SUPABASE_SERVICE_ROLE_KEY;

const stamp = Date.now();
const email = `uax.e2e.live.${stamp}@mailinator.com`;
const cashierEmail = `uax.cashier.live.${stamp}@mailinator.com`;
const password = `Uax!live-${stamp}Aa`;
const invId = `live-inv-${stamp}`;
const invOrdId = `live-inv-ord-${stamp}`;
const invRtId = `live-inv-rt-${stamp}`;
const loungeInvId = `live-lounge-inv-${stamp}`;
const ordId = `live-ord-${stamp}`;
const loungeHeldId = `live-lounge-held-${stamp}`;
const storeHeldId = `live-store-held-${stamp}`;

describe.skipIf(!live)('data layer ⇄ live Supabase', () => {
  let adminClient: any;
  let userId = '';
  let cashierId = '';
  let db: any;
  let api: typeof import('@/lib/db');

  beforeAll(async () => {
    adminClient = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const created = await adminClient.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: 'Live Test' } });
    if (created.error) throw created.error;
    userId = created.data.user.id;
    await adminClient
      .from('profiles')
      .update({
        role: 'MANAGER',
        account_type: 'STAFF',
        approval_status: 'approved',
        assigned_units: ['LOUNGE', 'STORE', 'CARWASH'],
      })
      .eq('id', userId);

    const createdCashier = await adminClient.auth.admin.createUser({
      email: cashierEmail,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'Live Cashier' },
    });
    if (createdCashier.error) throw createdCashier.error;
    cashierId = createdCashier.data.user.id;
    await adminClient
      .from('profiles')
      .update({
        role: 'CASHIER',
        account_type: 'STAFF',
        approval_status: 'approved',
        assigned_units: ['LOUNGE', 'STORE'],
      })
      .eq('id', cashierId);

    api = await import('@/lib/db');
    db = api.getSupabaseBrowserClient();
    await api.signInWithEmailAndPassword(db, email, password);
  }, 30_000);

  afterAll(async () => {
    await adminClient.from('user_held_bills').delete().in('id', [loungeHeldId, storeHeldId]);
    await adminClient.from('orders').delete().in('id', [ordId, loungeHeldId, storeHeldId]);
    await adminClient.from('inventory').delete().in('id', [invId, invOrdId, invRtId, loungeInvId]);
    if (cashierId) {
      await adminClient.from('profiles').delete().eq('id', cashierId);
      await adminClient.auth.admin.deleteUser(cashierId);
    }
    if (userId) {
      await adminClient.from('profiles').delete().eq('id', userId);
      await adminClient.auth.admin.deleteUser(userId);
    }
  }, 30_000);

  it('maps users/{uid} to the profiles row created by the signup trigger', async () => {
    const snap = await api.getDoc(api.doc(db, 'users', userId));
    expect(snap.exists()).toBe(true);
    expect(snap.data()?.role).toBe('MANAGER');
    expect(snap.data()?.email).toBe(email);
  });

  it('inventory: setDoc → getDoc → updateDoc(increment) → getDocs → deleteDoc', async () => {
    const ref = api.doc(db, 'inventory', invId);
    await api.setDoc(ref, { name: 'Live Item', category: 'LIVE_TEST', price: 10.5, stockLevel: 5, minStock: 1, unit: 'STORE', createdAt: Date.now() });

    const got = await api.getDoc(ref);
    expect(got.exists()).toBe(true);
    expect(got.data()).toMatchObject({ name: 'Live Item', stockLevel: 5, unit: 'STORE' });

    await api.updateDoc(ref, { stockLevel: api.increment(-2) }); // decreases are allowed for managers
    expect((await api.getDoc(ref)).data()?.stockLevel).toBe(3);

    const list = await api.getDocs(api.query(api.collection(db, 'inventory'), api.where('category', '==', 'LIVE_TEST'), api.orderBy('name'), api.limit(5)));
    expect(list.docs.map((d) => d.id)).toContain(invId);

    // Hard inventory deletion is restricted to ADMIN/SUPER_ADMIN by RLS; clean up via adminClient
    await adminClient.from('inventory').delete().eq('id', invId);
    expect((await api.getDoc(ref)).exists()).toBe(false);
  }, 30_000);

  it('orders: items array round-trips and order_items stay in sync', async () => {
    const invRef = api.doc(db, 'inventory', invOrdId);
    await api.setDoc(invRef, {
      name: 'Live Item',
      category: 'LIVE_TEST',
      price: 10.5,
      stockLevel: 5,
      minStock: 1,
      unit: 'STORE',
      department: 'STORE',
      createdAt: Date.now(),
    });
    const ref = api.doc(db, 'orders', ordId);
    await api.setDoc(ref, {
      type: 'STORE', department: 'STORE', status: 'PENDING', total: 21, cashierId: userId, timestamp: Date.now(),
      items: [{ productId: invOrdId, department: 'STORE', name: 'Live Item', quantity: 2, price: 10.5 }],
    });
    const got = await api.getDoc(ref);
    expect(got.data()?.items).toHaveLength(1);
    expect(got.data()?.total).toBe(21);

    await api.updateDoc(ref, { status: 'PAID' });
    expect((await api.getDoc(ref)).data()?.status).toBe('PAID');

    const { data } = await adminClient.from('order_items').select('*').eq('order_id', ordId);
    expect((data || []).length).toBeGreaterThanOrEqual(1);

    await adminClient.from('orders').delete().eq('id', ordId);
  }, 30_000);

  it('onSnapshot delivers the initial snapshot and a realtime update', async () => {
    const ref = api.doc(db, 'inventory', invRtId);
    await api.setDoc(ref, { name: 'RT Item', category: 'LIVE_TEST', price: 1, stockLevel: 8, minStock: 1, unit: 'STORE', createdAt: Date.now() });

    const seen: number[] = [];
    const unsubscribe = api.onSnapshot(ref, (s: any) => { if (s.exists()) seen.push(s.data().stockLevel); });
    await new Promise((r) => setTimeout(r, 3000)); // let the channel subscribe
    // Keep nudging the row (decreasing only) until the realtime event arrives; avoids a join-timing flake.
    const deadline = Date.now() + 25_000;
    let level = 7;
    while (!seen.some((v) => v < 8) && Date.now() < deadline) {
      await api.updateDoc(ref, { stockLevel: level-- });
      await new Promise((r) => setTimeout(r, 2000));
    }
    unsubscribe();

    expect(seen[0]).toBe(8);
    expect(seen.some((v) => v < 8)).toBe(true);
  }, 60_000);

  it('rejects client writes to server-only collections', async () => {
    await expect(api.setDoc(api.doc(db, 'staff_pins', 'x'), { codeHash: 'x' })).rejects.toThrow();
  });

  it('persists, retrieves, and finalizes Lounge and Store held orders as an authenticated CASHIER', async () => {
    // Seed temporary Lounge and Store inventory items
    await adminClient.from('inventory').upsert([
      {
        id: loungeInvId,
        firebase_id: loungeInvId,
        name: 'Live Lounge Espresso',
        category: 'Drinks',
        price: 300,
        stock_level: 10,
        min_stock: 1,
        unit: 'LOUNGE',
        department: 'LOUNGE',
      },
      {
        id: invId,
        firebase_id: invId,
        name: 'Live Store Water',
        category: 'Beverages',
        price: 150,
        stock_level: 12,
        min_stock: 2,
        unit: 'STORE',
        department: 'STORE',
      },
    ]);

    const cashierClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
    const signInRes = await cashierClient.auth.signInWithPassword({ email: cashierEmail, password });
    expect(signInRes.error).toBeNull();

    // 1. Hold a Lounge order via writeBatch (same flow as LoungePOS.handleHoldOrder)
    const loungeOrderData = {
      type: 'LOUNGE' as const,
      department: 'LOUNGE' as const,
      status: 'PENDING' as const,
      prepStatus: 'NEW' as const,
      total: 600,
      tableNumber: '05',
      cashierId,
      cashierName: 'Live Cashier',
      terminalId: 'UAX-NODE',
      registerSessionId: 'UAX-SESSION',
      timestamp: Date.now(),
      items: [
        {
          productId: loungeInvId,
          department: 'LOUNGE' as const,
          name: 'Live Lounge Espresso',
          price: 300,
          quantity: 2,
          category: 'Drinks',
          status: 'COMMITTED' as const,
        },
      ],
    };

    const holdBatch = api.writeBatch(cashierClient);
    const loungeHeldRef = api.doc(cashierClient, 'users', cashierId, 'held_bills', loungeHeldId);
    const loungeMasterRef = api.doc(cashierClient, 'orders', loungeHeldId);
    holdBatch.set(loungeHeldRef, loungeOrderData, { merge: true });
    holdBatch.set(loungeMasterRef, loungeOrderData, { merge: true });
    await holdBatch.commit();

    // Retrieve held Lounge bills via POS Recall query
    const recalledLounge = await api.getDocs(
      api.query(
        api.collection(cashierClient, 'users', cashierId, 'held_bills'),
        api.where('type', '==', 'LOUNGE')
      )
    );
    const heldLoungeDoc = recalledLounge.docs.find((d) => d.id === loungeHeldId);
    expect(heldLoungeDoc).toBeDefined();
    expect(heldLoungeDoc?.data()).toMatchObject({
      type: 'LOUNGE',
      department: 'LOUNGE',
      tableNumber: '05',
      total: 600,
    });
    expect(heldLoungeDoc?.data().items[0]).toMatchObject({
      productId: loungeInvId,
      department: 'LOUNGE',
      quantity: 2,
    });

    // Verify normalized order_items also persisted the product department
    const { data: syncedItems } = await adminClient
      .from('order_items')
      .select('product_id, department, quantity')
      .eq('order_id', loungeHeldId);
    expect(syncedItems).toEqual([
      { product_id: loungeInvId, department: 'LOUNGE', quantity: 2 },
    ]);

    // 2. Hold a Store order as CASHIER
    const storeOrderData = {
      type: 'STORE' as const,
      department: 'STORE' as const,
      status: 'PENDING' as const,
      total: 150,
      cashierId,
      cashierName: 'Live Cashier',
      terminalId: 'UAX-NODE',
      registerSessionId: 'UAX-SESSION',
      timestamp: Date.now(),
      items: [
        {
          productId: invId,
          department: 'STORE' as const,
          name: 'Live Store Water',
          price: 150,
          quantity: 1,
          category: 'Beverages',
          status: 'COMMITTED' as const,
        },
      ],
    };
    const storeBatch = api.writeBatch(cashierClient);
    storeBatch.set(api.doc(cashierClient, 'users', cashierId, 'held_bills', storeHeldId), storeOrderData, { merge: true });
    storeBatch.set(api.doc(cashierClient, 'orders', storeHeldId), storeOrderData, { merge: true });
    await storeBatch.commit();

    const recalledStore = await api.getDocs(
      api.query(
        api.collection(cashierClient, 'users', cashierId, 'held_bills'),
        api.where('type', '==', 'STORE')
      )
    );
    expect(recalledStore.docs.find((d) => d.id === storeHeldId)?.data()).toMatchObject({
      type: 'STORE',
      department: 'STORE',
      total: 150,
    });

    // 3. Finalize the held Lounge order as CASHIER (updates master order, deducts stock, deletes held_bill)
    const finalizeBatch = api.writeBatch(cashierClient);
    finalizeBatch.set(
      loungeMasterRef,
      {
        ...loungeOrderData,
        status: 'PAID',
        paymentMethod: 'CASH',
        paidAt: Date.now(),
        inventorySynced: true,
      },
      { merge: true }
    );
    finalizeBatch.update(api.doc(cashierClient, 'inventory', loungeInvId), {
      stockLevel: api.increment(-2),
      updatedAt: Date.now(),
    });
    finalizeBatch.delete(loungeHeldRef);
    await finalizeBatch.commit();

    expect((await api.getDoc(loungeHeldRef)).exists()).toBe(false);
    expect((await api.getDoc(loungeMasterRef)).data()?.status).toBe('PAID');
    expect((await api.getDoc(api.doc(cashierClient, 'inventory', loungeInvId))).data()?.stockLevel).toBe(8);

    // 4. Security guardrails: CASHIER still cannot alter catalog price or increase stock, and missing department is rejected
    await expect(
      api.updateDoc(api.doc(cashierClient, 'inventory', loungeInvId), { price: 1 })
    ).rejects.toThrow();
    await expect(
      api.setDoc(api.doc(cashierClient, 'users', cashierId, 'held_bills', `bad-${stamp}`), {
        type: 'LOUNGE',
        status: 'PENDING',
        total: 300,
        cashierId,
        timestamp: Date.now(),
        items: [{ productId: loungeInvId, name: 'Live Lounge Espresso', price: 300, quantity: 1 }],
      })
    ).rejects.toThrow(/identify the product department/i);
  }, 45_000);
});
