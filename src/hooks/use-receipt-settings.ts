'use client';

import { useState, useEffect } from 'react';
import { useDb } from '@/lib/data';
import { doc, onSnapshot, setDoc, addDoc, collection } from '@/lib/db';
import { toast } from '@/hooks/use-toast';
import { useProfile } from '@/hooks/use-profile';

import { PAYMENT_CONFIG, SYSTEM_CONFIG } from '@/lib/config';

export interface ReceiptCustomSection {
  id: string;
  title: string;
  content: string;
  enabled: boolean;
  order: number;
}

export interface ReceiptSettings {
  storeHeader: string;
  loungeHeader: string;
  carwashHeader: string;
  branchName: string;
  location: string;
  phone: string;
  paybill: string;
  accountNo: string;
  loungePaybill: string;
  loungeAccountNo: string;
  vatNumber?: string;
  legalEntityName?: string;
  footerNote: string;
  footerTagline: string;
  receiptSections?: ReceiptCustomSection[];
  updatedAt?: number;
  updatedBy?: string;
}

export const DEFAULT_RECEIPT_SETTINGS: ReceiptSettings = {
  storeHeader: SYSTEM_CONFIG.BUSINESS.NAME,
  loungeHeader: 'URBAN ADDRESS',
  carwashHeader: 'URBAN AUTO EXPRESS',
  branchName: 'NAKA CENTER BRANCH',
  location: 'NAKURU, KENYA',
  phone: '0789622622',
  paybill: PAYMENT_CONFIG.PAYBILL,
  accountNo: PAYMENT_CONFIG.ACCOUNT_NO,
  loungePaybill: PAYMENT_CONFIG.PAYBILL,
  loungeAccountNo: PAYMENT_CONFIG.ACCOUNT_NO,
  vatNumber: 'P051234567Z',
  legalEntityName: SYSTEM_CONFIG.BUSINESS.LEGAL_NAME,
  footerNote: 'THANK YOU FOR YOUR PATRONAGE',
  footerTagline: '',
  receiptSections: [],
};

export function normalizeReceiptSettings(data?: Partial<ReceiptSettings> | null): ReceiptSettings {
  const merged: ReceiptSettings = {
    ...DEFAULT_RECEIPT_SETTINGS,
    ...(data || {}),
  };

  // Replace legacy placeholder business names and footer taglines
  if (!merged.storeHeader || merged.storeHeader === 'URBAN ACCESSORIES') {
    merged.storeHeader = SYSTEM_CONFIG.BUSINESS.NAME;
  }
  if (merged.footerTagline === 'Urban Express Business OS' || merged.footerTagline === 'URBAN EXPRESS BUSINESS OS') {
    merged.footerTagline = '';
  }

  // Ensure single source of truth for payment details (Paybill 222111, Account No 038)
  if (!merged.paybill || merged.paybill === '516600') {
    merged.paybill = PAYMENT_CONFIG.PAYBILL;
  }
  if (!merged.accountNo || merged.accountNo === '035' || merged.accountNo === '449449') {
    merged.accountNo = PAYMENT_CONFIG.ACCOUNT_NO;
  }
  if (!merged.loungePaybill || merged.loungePaybill === '516600') {
    merged.loungePaybill = PAYMENT_CONFIG.PAYBILL;
  }
  if (!merged.loungeAccountNo || merged.loungeAccountNo === '449449' || merged.loungeAccountNo === '035') {
    merged.loungeAccountNo = PAYMENT_CONFIG.ACCOUNT_NO;
  }

  if (!merged.legalEntityName) {
    merged.legalEntityName = SYSTEM_CONFIG.BUSINESS.LEGAL_NAME;
  }

  merged.receiptSections = Array.isArray(merged.receiptSections) ? merged.receiptSections : [];
  return merged;
}

export function useReceiptSettings() {
  const firestore = useDb();
  const { profile } = useProfile();
  const [settings, setSettings] = useState<ReceiptSettings>(DEFAULT_RECEIPT_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!firestore) {
      setLoading(false);
      return;
    }

    const docRef = doc(firestore, 'settings', 'receipt_config');
    const unsubscribe = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        const data = docSnap.data() as Partial<ReceiptSettings>;
        setSettings(normalizeReceiptSettings(data));
      } else {
        setSettings(DEFAULT_RECEIPT_SETTINGS);
      }
      setLoading(false);
    }, (err) => {
      console.error('[RECEIPT_SETTINGS_ERROR]', err);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [firestore]);

  const updateSettings = async (newSettings: Partial<ReceiptSettings>) => {
    if (!firestore || !profile) return false;
    try {
      const merged = {
        ...settings,
        ...newSettings,
        updatedAt: Date.now(),
        updatedBy: profile.uid
      };

      await setDoc(doc(firestore, 'settings', 'receipt_config'), merged, { merge: true });

      await addDoc(collection(firestore, 'audit_logs'), {
        action: 'RECEIPT_CONFIG_UPDATE',
        userId: profile.uid,
        details: `Updated receipt header and branding settings (${merged.branchName})`,
        timestamp: Date.now(),
        severity: 'INFO'
      });

      toast({ 
        title: "Receipt Settings Saved", 
        description: "Updated thermal receipt headers, address, and branding." 
      });
      return true;
    } catch (err: any) {
      toast({ 
        variant: "destructive", 
        title: "Save Failed", 
        description: err.message || "Failed to update receipt settings." 
      });
      return false;
    }
  };

  return { settings, loading, updateSettings };
}
