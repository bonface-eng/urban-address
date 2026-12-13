'use client';

import { PageHeader } from '@/components/shared/page-layout';

import React, { useState, useMemo, useEffect } from 'react';
import { getAuth } from '@/lib/db';
import { 
  Search, 
  Plus, 
  Edit2, 
  Package, 
  Zap, 
  Wine,
  ShoppingBag,
  TrendingUp,
  AlertTriangle,
  Boxes,
  Printer,
  FileText,
  Clock,
  ArrowDownCircle,
  ArrowUpCircle,
  RefreshCcw,
  LayoutList,
  ChevronRight,
  ChevronLeft,
  Trash2,
  Info,
  Calendar,
  History,
  TrendingDown,
  Activity,
  CheckCircle2,
  Tag,
  BarChart3, 
  ShieldCheck,
  Barcode,
  Moon,
  Sun,
  Minus,
  Upload,
  ClipboardCheck,
  ArrowLeftRight,
  Archive,
  FileDown,
  DollarSign,
  Wallet,
  PackageX,
  Filter,
  ArrowUpDown,
  CheckSquare,
  Square,
  AlertCircle,
  Percent,
  Camera,
  Coins,
  Link as LinkIcon
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { notifyTelegramClientEvent } from '@/lib/telegram/client-events';
import { Product, BusinessUnit, Order, ProductDepartment } from '@/lib/types';
import { isCarwashServiceType, resolveCarwashServiceType, type CarwashServiceType } from '@/lib/carwash-service-type';
import { useDb, useCollection, useMemoSupabase } from '@/lib/data';
import { collection, query, orderBy, addDoc, where, doc, updateDoc, deleteDoc, getDocs, limit, writeBatch } from '@/lib/db';
import { toast } from '@/hooks/use-toast';
import { useProfile } from '@/hooks/use-profile';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { ImageUpload } from '@/components/shared/image-upload';
import { refreshProductCatalogueCache } from '@/lib/actions';
import { exportAsReceiptText } from '@/lib/csv-export';
import { ReceiptPreview } from '@/components/pos/receipt-preview';
import { calculateActualStockValue } from '@/lib/inventory-valuation';
import { can } from '@/lib/permissions';
import { getStoreProductImage } from '@/lib/store-product-images';
import { getLoungeProductImage } from '@/lib/lounge-product-images';
import Link from 'next/link';

const CATEGORIES = ['Accessories', 'Oils', 'Cleaning', 'Tyres', 'Parts', 'Drinks', 'Food', 'Tobacco', 'Other'];
const DEPARTMENT_CATEGORIES: Record<'STORE' | 'AUTO_ACCESSORIES', string[]> = {
  STORE: ['Beverages', 'Food & Snacks', 'Electronics', 'Home & Personal', 'Car Care', 'Car Accessories', 'Vehicle Parts', 'Vehicle Safety', 'Other'],
  AUTO_ACCESSORIES: ['Car Care', 'Car Accessories', 'Vehicle Parts', 'Vehicle Safety'],
};
const inventoryImage = (item: Product) => item.unit === 'STORE'
  ? getStoreProductImage(item)
  : item.unit === 'LOUNGE' ? getLoungeProductImage(item) : item.image;

type StockStatusFilter = 'ALL' | 'IN_STOCK' | 'LOW' | 'OUT' | 'NEEDS_PRICE' | 'NEEDS_STOCK' | 'NEEDS_REVIEW' | 'MISSING_IMAGE' | 'ARCHIVED';
type SortOption = 'name_asc' | 'name_desc' | 'price_desc' | 'price_asc' | 'stock_asc' | 'stock_desc' | 'value_desc';

export default function InventoryCatalogue() {
  const firestore = useDb();
  const { profile, isSuperAdmin, role } = useProfile();
  const canDeleteProduct = can(role, 'inventory.delete');
  
  const [mounted, setMounted] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [inlinePriceVal, setInlinePriceVal] = useState<string>('');
  
  const [activeUnitTab, setActiveUnitTab] = useState<BusinessUnit>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('uax_inventory_unit') as BusinessUnit) || 'STORE';
    }
    return 'STORE';
  });

  const [stockStatusFilter, setStockStatusFilter] = useState<StockStatusFilter>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('uax_inventory_status') as StockStatusFilter) || 'ALL';
    }
    return 'ALL';
  });

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('All');
  const [selectedDepartmentFilter, setSelectedDepartmentFilter] = useState<ProductDepartment | 'ALL'>('ALL');
  const [isRestoringStoreStocktake, setIsRestoringStoreStocktake] = useState(false);
  const [storeStocktakeRestored, setStoreStocktakeRestored] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('name_asc');
  
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 12;

  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);

  type InventoryWorkflow = 'product' | 'service' | 'details' | 'transfer' | 'import' | 'report';
  const [activeWorkflow, setActiveWorkflow] = useState<InventoryWorkflow | null>(null);

  const openWorkflow = (workflow: InventoryWorkflow, itemId?: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('workflow', workflow);
    if (itemId) url.searchParams.set('item', itemId);
    else url.searchParams.delete('item');
    window.history.pushState({ inventoryWorkflow: workflow }, '', url);
    setActiveWorkflow(workflow);
  };

  const closeWorkflow = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('workflow');
    url.searchParams.delete('item');
    window.history.replaceState({}, '', url);
    setActiveWorkflow(null);
  };

  const cancelWorkflow = () => {
    closeWorkflow();
    resetForms();
  };

  useEffect(() => {
    const syncWorkflowFromUrl = () => {
      const value = new URLSearchParams(window.location.search).get('workflow');
      const allowed: InventoryWorkflow[] = ['product', 'service', 'details', 'transfer', 'import', 'report'];
      setActiveWorkflow(allowed.includes(value as InventoryWorkflow) ? value as InventoryWorkflow : null);
    };
    syncWorkflowFromUrl();
    window.addEventListener('popstate', syncWorkflowFromUrl);
    return () => window.removeEventListener('popstate', syncWorkflowFromUrl);
  }, []);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFetchingAnalytics, setIsFetchingAnalytics] = useState(false);
  
  const [editingItem, setEditingItem] = useState<Product | null>(null);
  const [previewReport, setPreviewReport] = useState<any>(null);
  const [productAnalytics, setProductAnalytics] = useState<{
    lastSoldAt: number | null;
    totalSold: number;
    totalRevenue: number;
  } | null>(null);

  // SKU Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [stockLevel, setStockLevel] = useState('');
  const [minStock, setMinStock] = useState('');
  const [barcode, setBarcode] = useState('');
  const [unit, setUnit] = useState<BusinessUnit>('STORE');
  const [department, setDepartment] = useState<ProductDepartment>('STORE');
  const [imageUrl, setImageUrl] = useState('');

  // Service Form State
  const [serviceName, setServiceName] = useState('');
  const [serviceType, setServiceType] = useState<CarwashServiceType>('vehicle');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceCat, setServiceCategory] = useState('Detailing');
  const [serviceCommission, setServiceCommission] = useState('30');
  const [serviceCommissionNight, setServiceCommissionNight] = useState('30');
  const [serviceImageUrl, setServiceImageUrl] = useState('');

  // Bulk Import State
  const [csvData, setCsvData] = useState('');

  // Stock Transfer State
  const [transferItemId, setTransferItemId] = useState<string>('');
  const [transferTargetUnit, setTransferTargetUnit] = useState<BusinessUnit>('LOUNGE');
  const [transferQuantity, setTransferQuantity] = useState<string>('1');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (mounted) {
      localStorage.setItem('uax_inventory_unit', activeUnitTab);
      localStorage.setItem('uax_inventory_status', stockStatusFilter);
    }
  }, [activeUnitTab, stockStatusFilter, mounted]);

  const inventoryQuery = useMemoSupabase(() => {
    if (!firestore || !profile) return null;
    return query(collection(firestore, 'inventory'), orderBy('name', 'asc'));
  }, [firestore, profile?.uid]);

  const { data: inventory, loading: inventoryLoading, error: inventoryError } = useCollection<Product>(inventoryQuery);

  const storeStocktakeRestoreCount = useMemo(() =>
    inventory?.filter(item => item.unit === 'STORE'
      && item.sourceRef?.startsWith('INVENTORY-PDF:STORE:')
      && item.department !== 'STORE').length ?? 0,
  [inventory]);
  const canRestoreStoreStocktake = isSuperAdmin
    || ['ADMIN', 'MANAGER', 'SUPERVISOR'].includes(profile?.role || '');

  const restoreStoreStocktake = async () => {
    if (!canRestoreStoreStocktake || !storeStocktakeRestoreCount || isRestoringStoreStocktake) return;
    const confirmed = window.confirm(
      `Restore ${storeStocktakeRestoreCount} products from the 6 December 2026 Store stocktake? This only restores their Store department. Current prices, stock, categories, images and sales history will be preserved.`
    );
    if (!confirmed) return;

    setIsRestoringStoreStocktake(true);
    try {
      const { data, error } = await getSupabaseBrowserClient().rpc('restore_store_inventory_20261206');
      if (error) throw error;
      setStoreStocktakeRestored(true);
      toast({
        title: 'Store inventory restored',
        description: `${Number(data) || 0} stocktake products returned to the Store catalog.`,
      });
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Store inventory recovery failed',
        description: error instanceof Error ? error.message : 'The database rejected the recovery. No stock changes were made.',
      });
    } finally {
      setIsRestoringStoreStocktake(false);
    }
  };

  // Product sales analytics are subscribed only while a product detail sheet is open.
  // This keeps the totals live and avoids a one-time getDocs snapshot.
  const productOrdersQuery = useMemoSupabase(() => {
    if (!firestore || activeWorkflow !== 'details' || !editingItem?.id) return null;
    return query(
      collection(firestore, 'orders'),
      where('status', '==', 'PAID')
    );
  }, [firestore, activeWorkflow, editingItem?.id]);
  const { data: productOrders, loading: productOrdersLoading } = useCollection<Order>(productOrdersQuery);

  useEffect(() => {
    if (activeWorkflow !== 'details' || !editingItem?.id) {
      setProductAnalytics(null);
      setIsFetchingAnalytics(false);
      return;
    }
    if (productOrdersLoading || productOrders === null) {
      setIsFetchingAnalytics(true);
      return;
    }

    let lastSoldAt: number | null = null;
    let totalSold = 0;
    let totalRevenue = 0;
    productOrders.forEach(order => {
      const matches = order.items?.filter(item => item.productId === editingItem.id) || [];
      if (matches.length > 0) {
        if (lastSoldAt === null || order.timestamp > lastSoldAt) lastSoldAt = order.timestamp;
        matches.forEach(item => {
          totalSold += item.quantity;
          totalRevenue += item.price * item.quantity;
        });
      }
    });
    setProductAnalytics({ lastSoldAt, totalSold, totalRevenue });
    setIsFetchingAnalytics(false);
  }, [activeWorkflow, editingItem?.id, productOrders, productOrdersLoading]);

  useEffect(() => {
    if (!inventory?.length) return;
    const itemId = new URLSearchParams(window.location.search).get('item');
    if (!itemId || editingItem?.id === itemId) return;
    const item = inventory.find(record => record.id === itemId);
    if (!item) return;
    setEditingItem(item);
    if (item.unit === 'CARWASH') {
      setServiceName(item.name);
      setServiceType(resolveCarwashServiceType(item.serviceType));
      setServicePrice(String(item.price));
      setServiceCategory(item.category);
      setServiceCommission(String(item.commission ?? 30));
      setServiceCommissionNight(String(item.commissionNightShift ?? 30));
      setServiceImageUrl(item.image || '');
    } else {
      setName(item.name);
      setDescription(item.description || '');
      setCategory(item.category);
      setPrice(String(item.price));
      setCostPrice(String(item.costPrice ?? ''));
      setStockLevel(String(item.stockLevel));
      setMinStock(String(item.minStock));
      setBarcode(item.barcode || '');
      setUnit(item.unit);
      setDepartment(item.department || (item.unit === 'LOUNGE' ? 'LOUNGE' : 'STORE'));
      setImageUrl(item.image || '');
    }
  }, [inventory, editingItem?.id]);

  const handleQuickStockAdjust = async (item: Product, delta: number) => {
    if (!firestore || !profile) return;
    if (!isSuperAdmin) {
      toast({
        variant: "destructive",
        title: "Stock adjustment requires approval",
        description: "Submit this change through the Urban Address Telegram bot using /request_stock_adjustment " + item.id + " " + (delta > 0 ? "+" : "") + delta + " REASON.",
      });
      return;
    }
    const newStock = Math.max(0, (item.stockLevel || 0) + delta);
    try {
      await updateDoc(doc(firestore, 'inventory', item.id!), { stockLevel: newStock, updatedAt: Date.now() });
      await notifyTelegramClientEvent(getAuth().currentUser, { type: 'STOCK_ADJUSTMENT', item: item.name, before: item.stockLevel || 0, after: newStock, minimum: item.minStock || 0, unit: item.unit });
      await addDoc(collection(firestore, 'audit_logs'), {
        action: 'STOCK_ADJUSTMENT',
        userId: profile.uid,
        details: `Adjusted stock for ${item.name} (${delta > 0 ? '+' : ''}${delta}): ${item.stockLevel} -> ${newStock}`,
        timestamp: Date.now(),
        severity: 'INFO'
      });
      toast({ title: "Stock Updated", description: `${item.name}: ${newStock} units` });
    } catch (err) {
      toast({ variant: "destructive", title: "Stock update failed" });
    }
  };

  const handleQuickPriceUpdate = async (item: Product, newPrice: number | null) => {
    if (!firestore || !profile || !item.id) return;
    try {
      await updateDoc(doc(firestore, 'inventory', item.id), { 
        price: newPrice, 
        updatedBy: profile.email || profile.uid,
        updatedAt: Date.now() 
      });
      await addDoc(collection(firestore, 'audit_logs'), {
        action: 'PRICE_UPDATE',
        userId: profile.uid,
        details: `Updated price for ${item.name} from ${item.price ?? 'NULL'} to ${newPrice ?? 'NULL'}`,
        timestamp: Date.now(),
        severity: 'INFO'
      });
      toast({ title: "Price Updated", description: `${item.name}: ${newPrice !== null ? `KES ${newPrice.toLocaleString()}` : 'Price unset'}` });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Price update failed", description: err.message });
    }
  };

  const handleToggleArchive = async (item: Product) => {
    if (!firestore || !profile) return;
    const newArchived = !item.archived;
    try {
      await updateDoc(doc(firestore, 'inventory', item.id!), { 
        archived: newArchived, 
        updatedAt: Date.now() 
      });
      await addDoc(collection(firestore, 'audit_logs'), {
        action: newArchived ? 'ARCHIVE_ITEM' : 'RESTORE_ITEM',
        userId: profile.uid,
        details: `${newArchived ? 'Archived' : 'Restored'} ${item.name} in ${item.unit}`,
        timestamp: Date.now(),
        severity: 'WARNING'
      });
      toast({ 
        title: newArchived ? "Item Archived" : "Item Restored", 
        description: `${item.name} is now ${newArchived ? 'hidden from POS catalog' : 'active'}` 
      });
    } catch (err) {
      toast({ variant: "destructive", title: "Failed to update item state" });
    }
  };

  const handleBulkImport = async () => {
    if (!firestore || !profile || !csvData.trim()) return;
    setIsSubmitting(true);
    try {
      const lines = csvData.trim().split('\n');
      const header = lines[0].toLowerCase().split(',').map(h => h.trim());
      
      let count = 0;
      for (let i = 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const row = lines[i].split(',').map(c => c.trim().replace(/^["']|["']$/g, ''));
        const rowData: any = {};
        header.forEach((h, idx) => { rowData[h] = row[idx]; });
        
        if (!rowData.name) continue;

        const targetUnit = (rowData.unit?.toUpperCase() as BusinessUnit) || activeUnitTab;
        const targetDepartment: ProductDepartment =
          targetUnit === 'LOUNGE'
            ? 'LOUNGE'
            : targetUnit === 'CARWASH'
              ? 'CARWASH'
              : rowData.department === 'AUTO_ACCESSORIES'
                ? 'AUTO_ACCESSORIES'
                : 'STORE';

        await addDoc(collection(firestore, 'inventory'), {
          name: rowData.name,
          category: rowData.category || 'Other',
          price: Number(rowData.price) || 0,
          costPrice: Number(rowData.costprice || rowData.cost) || 0,
          stockLevel: Number(rowData.stocklevel || rowData.stock) || 0,
          minStock: Number(rowData.minstock || rowData.min) || 5,
          barcode: rowData.barcode || null,
          unit: targetUnit,
          department: targetDepartment,
          archived: false,
          createdAt: Date.now(),
          updatedAt: Date.now()
        });
        count++;
      }

      await addDoc(collection(firestore, 'audit_logs'), {
        action: 'BULK_STOCK_IMPORT',
        userId: profile.uid,
        details: `Bulk imported ${count} inventory records into ${activeUnitTab}`,
        timestamp: Date.now(),
        severity: 'INFO'
      });

      toast({ title: "Bulk Import Complete", description: `Added ${count} items to inventory catalog.` });
      closeWorkflow();
      setCsvData('');
    } catch (err: any) {
      toast({ variant: "destructive", title: "Import Failed", description: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExportCSV = () => {
    if (!filteredInventory || filteredInventory.length === 0) {
      toast({ title: "No Data", description: "No items match current filters to export." });
      return;
    }

    const headers = ['ID', 'Name', 'Category', 'Subcategory', 'Size', 'Unit', 'Barcode', 'Sale Price (KES)', 'Cost Price (KES)', 'Stock Level', 'Min Stock Alert', 'Stock Value (KES)', 'Needs Review', 'Review Notes', 'Status'];
    const rows = filteredInventory.map(item => {
      const isLow = item.unit !== 'CARWASH' && item.stockLevel !== null && (item.stockLevel || 0) <= (item.minStock || 0);
      const isOut = item.unit !== 'CARWASH' && item.stockLevel !== null && (item.stockLevel || 0) === 0;
      const statusStr = item.archived ? 'ARCHIVED' : (item.unit === 'CARWASH' ? 'SERVICE' : (isOut ? 'OUT OF STOCK' : (isLow ? 'LOW STOCK' : 'IN STOCK')));
      const itemVal = item.unit === 'CARWASH' ? 0 : ((item.price || 0) * (item.stockLevel || 0));

      return [
        `"${item.id || ''}"`,
        `"${item.name.replace(/"/g, '""')}"`,
        `"${item.category}"`,
        `"${(item as any).subcategory || ''}"`,
        `"${item.size || ''}"`,
        `"${item.unit}"`,
        `"${item.barcode || ''}"`,
        item.price !== null && item.price !== undefined ? item.price : 'UNSET',
        item.costPrice || 0,
        item.unit === 'CARWASH' ? 'UNLIMITED' : (item.stockLevel !== null && item.stockLevel !== undefined ? item.stockLevel : 'UNSET'),
        item.minStock || 0,
        itemVal,
        `"${item.needsReview ? 'YES' : 'NO'}"`,
        `"${(item.reviewNotes || '').replace(/"/g, '""')}"`,
        `"${statusStr}"`
      ].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Inventory_${activeUnitTab}_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    
    if (link.parentNode) document.body.removeChild(link);
    toast({ title: "Export Complete", description: `Exported ${filteredInventory.length} inventory records.` });
  };

  const handleExecuteTransfer = async () => {
    if (!firestore || !profile || !transferItemId || !inventory) return;
    const qty = parseInt(transferQuantity, 10);
    if (isNaN(qty) || qty <= 0) {
      toast({ variant: "destructive", title: "Invalid Quantity", description: "Enter a positive transfer amount." });
      return;
    }

    const sourceItem = inventory.find(i => i.id === transferItemId);
    if (!sourceItem || !sourceItem.id) return;

    if ((sourceItem.stockLevel || 0) < qty) {
      toast({ variant: "destructive", title: "Insufficient Stock", description: `Only ${sourceItem.stockLevel} units available in ${sourceItem.unit}.` });
      return;
    }

    setIsSubmitting(true);
    try {
      const sourceRef = doc(firestore, 'inventory', sourceItem.id);
      const newSourceStock = sourceItem.stockLevel - qty;
      await updateDoc(sourceRef, { stockLevel: newSourceStock, updatedAt: Date.now() });

      const targetExisting = inventory.find(i => 
        i.unit === transferTargetUnit && 
        ((sourceItem.barcode && i.barcode === sourceItem.barcode) || i.name.toLowerCase() === sourceItem.name.toLowerCase())
      );

      if (targetExisting && targetExisting.id) {
        const targetRef = doc(firestore, 'inventory', targetExisting.id);
        await updateDoc(targetRef, {
          stockLevel: (targetExisting.stockLevel || 0) + qty,
          updatedAt: Date.now()
        });
      } else {
        const targetDepartment: ProductDepartment =
          transferTargetUnit === 'LOUNGE'
            ? 'LOUNGE'
            : transferTargetUnit === 'CARWASH'
              ? 'CARWASH'
              : sourceItem.department === 'AUTO_ACCESSORIES'
                ? 'AUTO_ACCESSORIES'
                : 'STORE';
        await addDoc(collection(firestore, 'inventory'), {
          name: sourceItem.name,
          category: sourceItem.category,
          price: sourceItem.price,
          costPrice: sourceItem.costPrice || 0,
          stockLevel: qty,
          minStock: sourceItem.minStock || 5,
          barcode: sourceItem.barcode || null,
          unit: transferTargetUnit,
          department: targetDepartment,
          image: sourceItem.image || null,
          archived: false,
          createdAt: Date.now(),
          updatedAt: Date.now()
        });
      }

      await addDoc(collection(firestore, 'audit_logs'), {
        action: 'STOCK_TRANSFER',
        userId: profile.uid,
        details: `Transferred ${qty}x ${sourceItem.name} from ${sourceItem.unit} to ${transferTargetUnit}`,
        timestamp: Date.now(),
        severity: 'INFO'
      });

      toast({ 
        title: "Transfer Complete", 
        description: `Moved ${qty} units of ${sourceItem.name} to ${transferTargetUnit}.` 
      });

      closeWorkflow();
      setTransferItemId('');
      setTransferQuantity('1');
    } catch (err: any) {
      toast({ variant: "destructive", title: "Transfer Failed", description: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredInventory = useMemo(() => {
    if (!inventory) return [];
    
    return inventory.filter(item => {
      const matchesUnit = item.unit === activeUnitTab;
      const matchesDepartment = activeUnitTab !== 'STORE' || selectedDepartmentFilter === 'ALL' || item.department === selectedDepartmentFilter;

      if (stockStatusFilter === 'ARCHIVED') {
        if (!item.archived || !matchesUnit) return false;
      } else {
        if (item.archived) return false;
      }

      const matchesCategory = selectedCategoryFilter === 'All' || item.category === selectedCategoryFilter;
      const matchesSearch = item.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          item.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (item.barcode && item.barcode.toLowerCase().includes(searchTerm.toLowerCase()));

      let matchesStatus = true;
      if (stockStatusFilter === 'IN_STOCK') {
        matchesStatus = item.unit === 'CARWASH' || (item.stockLevel !== null && item.stockLevel !== undefined && (item.stockLevel || 0) > (item.minStock || 0));
      } else if (stockStatusFilter === 'LOW') {
        matchesStatus = item.unit !== 'CARWASH' && item.stockLevel !== null && item.stockLevel !== undefined && (item.stockLevel || 0) <= (item.minStock || 0) && (item.stockLevel || 0) > 0;
      } else if (stockStatusFilter === 'OUT') {
        matchesStatus = item.unit !== 'CARWASH' && item.stockLevel !== null && item.stockLevel !== undefined && (item.stockLevel || 0) === 0;
      } else if (stockStatusFilter === 'NEEDS_PRICE') {
        matchesStatus = item.price === null || item.price === undefined || item.price <= 0;
      } else if (stockStatusFilter === 'NEEDS_STOCK') {
        matchesStatus = item.unit !== 'CARWASH' && (item.stockLevel === null || item.stockLevel === undefined);
      } else if (stockStatusFilter === 'MISSING_IMAGE') {
        matchesStatus = !inventoryImage(item);
      } else if (stockStatusFilter === 'NEEDS_REVIEW') {
        matchesStatus = item.needsReview === true;
      }

      return matchesUnit && matchesDepartment && matchesCategory && matchesSearch && matchesStatus;
    }).sort((a, b) => {
      switch (sortBy) {
        case 'name_asc': return a.name.localeCompare(b.name);
        case 'name_desc': return b.name.localeCompare(a.name);
        case 'price_desc': return (b.price ?? 0) - (a.price ?? 0);
        case 'price_asc': return (a.price ?? 0) - (b.price ?? 0);
        case 'stock_desc': return (b.stockLevel ?? 0) - (a.stockLevel ?? 0);
        case 'stock_asc': return (a.stockLevel ?? 0) - (b.stockLevel ?? 0);
        case 'value_desc': return ((b.price ?? 0) * (b.stockLevel ?? 0)) - ((a.price ?? 0) * (a.stockLevel ?? 0));
        default: return 0;
      }
    });
  }, [inventory, searchTerm, activeUnitTab, selectedDepartmentFilter, selectedCategoryFilter, stockStatusFilter, sortBy]);

  const totalPages = Math.ceil(filteredInventory.length / itemsPerPage);
  const paginatedInventory = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredInventory.slice(start, start + itemsPerPage);
  }, [filteredInventory, currentPage]);

  const stats = useMemo(() => {
    if (!inventory) return { 
      total: 0, lowStock: 0, outOfStock: 0, archivedCount: 0,
      needsPriceCount: 0, needsStockCount: 0, needsReviewCount: 0, missingImageCount: 0,
      totalValue: 0, totalCost: 0, estProfit: 0, actualStockValue: 0, missingCostCount: 0, lowStockItems: [],
      outOfStockItems: [], categoryValues: {} as Record<string, number>
    };

    const unitInventory = inventory.filter(i => i.unit === activeUnitTab && (activeUnitTab !== 'STORE' || selectedDepartmentFilter === 'ALL' || i.department === selectedDepartmentFilter));
    const activeItems = unitInventory.filter(i => !i.archived);
    const archivedItems = unitInventory.filter(i => i.archived);
    
    const lowStockItems = activeItems.filter(i => i.unit !== 'CARWASH' && i.stockLevel !== null && (i.stockLevel || 0) <= (i.minStock || 0) && (i.stockLevel || 0) > 0);
    const outOfStockItems = activeItems.filter(i => i.unit !== 'CARWASH' && i.stockLevel !== null && (i.stockLevel || 0) === 0);
    const needsPriceItems = activeItems.filter(i => i.price === null || i.price === undefined || i.price <= 0);
    const needsStockItems = activeItems.filter(i => i.unit !== 'CARWASH' && (i.stockLevel === null || i.stockLevel === undefined));
    const needsReviewItems = activeItems.filter(i => i.needsReview === true);
    const missingImageItems = activeItems.filter(i => !inventoryImage(i));

    let totalValue = 0;
    let totalCost = 0;
    const categoryValues: Record<string, number> = {};

    activeItems.forEach(item => {
      if (item.unit !== 'CARWASH') {
        const itemVal = (item.price || 0) * (item.stockLevel || 0);
        const itemCost = (item.costPrice || 0) * (item.stockLevel || 0);
        totalValue += itemVal;
        totalCost += itemCost;
        categoryValues[item.category] = (categoryValues[item.category] || 0) + itemVal;
      }
    });

    // Actual stock value at cost over the same item set as the cards above
    // (active tab + department filter, archived excluded). Items without a
    // cost price contribute 0 and are counted for the card subtitle.
    const actualStock = calculateActualStockValue(activeItems);

    return {
      total: activeItems.length, lowStock: lowStockItems.length, outOfStock: outOfStockItems.length,
      archivedCount: archivedItems.length, needsPriceCount: needsPriceItems.length,
      needsStockCount: needsStockItems.length, needsReviewCount: needsReviewItems.length,
      missingImageCount: missingImageItems.length,
      totalValue, totalCost, estProfit: totalValue - totalCost,
      actualStockValue: actualStock.total, missingCostCount: actualStock.missingCostCount,
      lowStockItems, outOfStockItems, categoryValues
    };
  }, [inventory, activeUnitTab, selectedDepartmentFilter]);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firestore || !profile) return;
    
    setIsSubmitting(true);
    toast({ title: "Saving product", description: `Updating the inventory record for ${name}.` });
    
    const parsedPrice = price.trim() !== '' ? Number(price) : null;
    const parsedStock = stockLevel.trim() !== '' ? Number(stockLevel) : null;
    const parsedMinStock = minStock.trim() !== '' ? Number(minStock) : null;
    if (!name.trim() || !category.trim() || parsedPrice === null || !Number.isFinite(parsedPrice) || parsedPrice < 0 ||
      (costPrice.trim() && (!Number.isFinite(Number(costPrice)) || Number(costPrice) < 0)) ||
      (!editingItem && (parsedStock === null || !Number.isFinite(parsedStock) || parsedStock < 0)) ||
      (!editingItem && (parsedMinStock === null || !Number.isFinite(parsedMinStock) || parsedMinStock < 0))) {
      toast({ variant: 'destructive', title: 'Check product details', description: 'Enter a name, category, and valid non-negative prices and stock values.' });
      setIsSubmitting(false);
      return;
    }
    const normalizedBarcode = barcode.trim();
    const duplicateBarcode = normalizedBarcode && inventory?.some(item => item.id !== editingItem?.id &&
      String(item.barcode || '').trim().toLocaleLowerCase() === normalizedBarcode.toLocaleLowerCase());
    if (duplicateBarcode) {
      toast({ variant: 'destructive', title: 'Duplicate SKU or barcode', description: 'That code is already assigned to another product.' });
      setIsSubmitting(false);
      return;
    }
    const mayChangeDepartment = isSuperAdmin || profile.role === 'ADMIN';
    const nextDepartment: ProductDepartment = unit === 'LOUNGE'
      ? 'LOUNGE'
      : (mayChangeDepartment ? department : (editingItem?.department || 'STORE'));
    if (editingItem && nextDepartment !== (editingItem.department || (editingItem.unit === 'LOUNGE' ? 'LOUNGE' : 'STORE')) && !mayChangeDepartment) {
      toast({ variant: 'destructive', title: 'Department change requires administrator access' });
      setIsSubmitting(false);
      return;
    }

    const productData = { 
      name, 
      description: description.trim() || null,
      category, 
      price: parsedPrice, 
      costPrice: Number(costPrice) || 0,
      ...(!editingItem ? { stockLevel: parsedStock, minStock: parsedMinStock } : {}),
      barcode: normalizedBarcode || null,
      unit: unit || activeUnitTab, 
      department: nextDepartment,
      image: imageUrl || null, 
      updatedBy: profile.email || profile.uid,
      updatedAt: Date.now() 
    };

    try {
      if (editingItem) { 
        await updateDoc(doc(firestore, 'inventory', editingItem.id!), productData); 
        toast({ title: "Handshake Complete", description: "Product SKU synchronized successfully." });
      } else { 
        await addDoc(collection(firestore, 'inventory'), { ...productData, archived: false, createdAt: Date.now() }); 
        toast({ title: "Handshake Complete", description: "New SKU added to master ledger." });
      }
      await refreshProductCatalogueCache();
      closeWorkflow();
      resetForms();
    } catch (err) { 
      toast({ variant: "destructive", title: "Product save failed", description: "Your form is still open. Please retry." }); 
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firestore || !profile) return;

    if (!isCarwashServiceType(serviceType)) {
      toast({ variant: 'destructive', title: 'Invalid service type', description: 'Choose Vehicle or Carpet.' });
      return;
    }
    
    setIsSubmitting(true);
    toast({ title: "Saving service", description: `Updating detailing service: ${serviceName}` });

    const serviceData = { 
      name: serviceName, 
      serviceType,
      category: serviceCat, 
      price: Number(servicePrice), 
      commission: Number(serviceCommission), 
      commissionNightShift: Number(serviceCommissionNight),
      stockLevel: 999999, 
      minStock: 0, 
      unit: 'CARWASH' as const, 
      department: 'CARWASH' as const,
      image: serviceImageUrl || null, 
      updatedAt: Date.now() 
    };
    try {
      if (editingItem) { 
        await updateDoc(doc(firestore, 'inventory', editingItem.id!), serviceData); 
        toast({ title: "Node Updated", description: "Service configuration synchronized." }); 
      } else { 
        await addDoc(collection(firestore, 'inventory'), { ...serviceData, archived: false, createdAt: Date.now() }); 
        toast({ title: "Node Active", description: "New detailing service added." }); 
      }
      closeWorkflow();
      resetForms();
    } catch (err) { toast({ variant: "destructive", title: "Service save failed", description: "Your form is still open. Please retry." }); }
    finally { setIsSubmitting(false); }
  };

  const handlePrintLowStock = () => {
    if (stats.lowStockItems.length === 0) {
      toast({ title: "No Items Detected", description: "All active items are above reorder thresholds." });
      return;
    }
    const reportData = {
      type: 'SYSTEM-REPORT',
      reportType: 'LOW-STOCK-REPORT',
      displayTitle: 'LOW STOCK AUDIT',
      total: stats.lowStockItems.length,
      timestamp: Date.now(),
      items: stats.lowStockItems.map(i => ({ 
        name: i.name, 
        quantity: i.stockLevel, 
        price: i.minStock 
      }))
    };
    setPreviewReport(reportData);
    openWorkflow('report');
  };

  const handlePrintOutOfStock = () => {
    if (stats.outOfStockItems.length === 0) {
      toast({ title: "Inventory Full", description: "No items are currently out of stock." });
      return;
    }
    const reportData = {
      type: 'SYSTEM-REPORT',
      reportType: 'INVENTORY-REPORT',
      displayTitle: 'ZERO BALANCE AUDIT',
      total: stats.outOfStockItems.length,
      timestamp: Date.now(),
      items: stats.outOfStockItems.map(i => ({ 
        name: i.name, 
        quantity: 0, 
        price: i.price 
      }))
    };
    setPreviewReport(reportData);
    openWorkflow('report');
  };

  const openEdit = (item: Product) => {
    setEditingItem(item);
    if (item.unit === 'CARWASH') {
      setServiceName(item.name);
      setServiceType(resolveCarwashServiceType(item.serviceType));
      setServicePrice(item.price !== null && item.price !== undefined ? item.price.toString() : '');
      setServiceCategory(item.category);
      setServiceCommission(item.commission?.toString() || '30');
      setServiceCommissionNight(item.commissionNightShift?.toString() || '30');
      setServiceImageUrl(item.image || '');
      openWorkflow('service', item.id);
    } else {
      setName(item.name);
      setDescription(item.description || '');
      setCategory(item.category);
      setPrice(item.price !== null && item.price !== undefined ? item.price.toString() : '');
      setCostPrice(item.costPrice?.toString() || '');
      setStockLevel(item.stockLevel !== null && item.stockLevel !== undefined ? item.stockLevel.toString() : '');
      setMinStock(item.minStock?.toString() || '5');
      setBarcode(item.barcode || '');
      setUnit(item.unit);
      setDepartment(item.department || (item.unit === 'LOUNGE' ? 'LOUNGE' : 'STORE'));
      setImageUrl(inventoryImage(item) || '');
      openWorkflow('product', item.id);
    }
  };

  const openDetails = (item: Product) => {
    setEditingItem(item);
    setProductAnalytics(null);
    openWorkflow('details', item.id);
  };

  const resetForms = () => { 
    setEditingItem(null); setName(''); setDescription(''); setCategory(''); setPrice(''); setCostPrice('');
    setStockLevel(''); setMinStock(''); setBarcode(''); setUnit('STORE'); setDepartment('STORE'); setImageUrl('');
    setServiceName(''); setServiceType('vehicle'); setServicePrice(''); setServiceCommission('30'); setServiceCommissionNight('30');
    setServiceImageUrl(''); setProductAnalytics(null);
  };

  const toggleSelectItem = (id: string) => {
    setSelectedItemIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
  };

  const toggleSelectAll = () => {
    if (selectedItemIds.length === paginatedInventory.length) setSelectedItemIds([]);
    else setSelectedItemIds(paginatedInventory.map(i => i.id!).filter(Boolean));
  };

  // Admin permanent delete (server-verified via /api/admin/inventory/[id]).
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [deleteImpact, setDeleteImpact] = useState<any>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const openDelete = async (item: Product) => {
    setDeleteTarget(item);
    setBulkDeleteOpen(false);
    setDeleteConfirmName('');
    setDeleteError('');
    setDeleteImpact(null);
    try {
      const idToken = await getAuth().currentUser?.getIdToken();
      const res = await fetch(`/api/admin/inventory/${item.id}`, {
        headers: idToken ? { Authorization: `Bearer ${idToken}` } : undefined,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || 'Failed to load delete impact summary.');
      setDeleteImpact(body.impact);
    } catch (err: any) {
      setDeleteError(err.message);
    }
  };

  const closeDelete = () => {
    setDeleteTarget(null);
    setBulkDeleteOpen(false);
    setDeleteConfirmName('');
    setDeleteError('');
    setDeleteImpact(null);
  };

  const confirmDeleteProducts = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      const idToken = await getAuth().currentUser?.getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const ids = bulkDeleteOpen ? [...selectedItemIds] : (deleteTarget?.id ? [deleteTarget.id] : []);
      const confirmName = bulkDeleteOpen ? 'DELETE' : deleteConfirmName.trim();
      let deletedCount = 0;
      for (const productId of ids) {
        const res = await fetch(`/api/admin/inventory/${productId}`, {
          method: 'DELETE',
          headers,
          body: JSON.stringify({ confirmName }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(body?.error || 'Delete failed.');
        deletedCount += 1;
      }
      setSelectedItemIds(prev => prev.filter(id => !ids.includes(id)));
      closeDelete();
      toast({
        title: deletedCount === 1 ? 'Product deleted' : `${deletedCount} products deleted`,
        description: 'Deletion was recorded in the admin action log. Financial history snapshots were preserved.',
      });
    } catch (err: any) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  };

  if (!mounted) return null;

  if (!activeWorkflow) {
    return (
    <div className="space-y-4 md:space-y-6 pb-12 max-w-[1600px] mx-auto px-1 md:px-0 ua-compact-page">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-2 pt-2">
        <div>
          <PageHeader title="Inventory" breadcrumb={["Operations", "Inventory"]} className="mb-0" />
          <p className="text-zinc-500 mt-1 uppercase text-[10px] font-bold tracking-widest">Stock and Service Management</p>
        </div>
      </div>

      <Tabs value={activeUnitTab} onValueChange={(v: any) => { setActiveUnitTab(v); setSelectedCategoryFilter('All'); setSelectedItemIds([]); setCurrentPage(1); }} className="w-full px-2">
        <TabsList className="bg-white p-1.5 rounded-[1.5rem] h-16 mb-4 md:mb-8 shadow-sm border border-zinc-100 flex w-full overflow-x-auto no-scrollbar">
          <TabsTrigger value="STORE" className="flex-1 rounded-xl h-full uppercase font-black text-[10px] tracking-widest gap-2 md:gap-3 data-[state=active]:bg-zinc-900 data-[state=active]:text-white transition-all whitespace-nowrap">
             <ShoppingBag className="w-3.5 h-3.5 md:w-4 md:h-4" /> Retail Shop
           </TabsTrigger>
           <TabsTrigger value="LOUNGE" className="flex-1 rounded-xl h-full uppercase font-black text-[10px] tracking-widest gap-2 md:gap-3 data-[state=active]:bg-amber-600 data-[state=active]:text-white transition-all whitespace-nowrap">
             <Wine className="w-3.5 h-3.5 md:w-4 md:h-4" /> Lounge
           </TabsTrigger>
           <TabsTrigger value="CARWASH" className="flex-1 rounded-xl h-full uppercase font-black text-[10px] tracking-widest gap-2 md:gap-3 data-[state=active]:bg-primary data-[state=active]:text-white transition-all whitespace-nowrap">
             <Zap className="w-3.5 h-3.5 md:w-4 md:h-4" /> Services
           </TabsTrigger>
        </TabsList>

        {activeUnitTab === 'STORE' && <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Inventory department filter">
          {(['ALL', 'STORE', 'AUTO_ACCESSORIES'] as const).map(value => <Button key={value} type="button" size="sm" variant={selectedDepartmentFilter === value ? 'default' : 'outline'} onClick={() => { setSelectedDepartmentFilter(value); setSelectedCategoryFilter('All'); setCurrentPage(1); }} className="rounded-full text-[10px] font-bold uppercase tracking-widest">{value === 'ALL' ? 'All Store Departments' : value === 'STORE' ? 'Store' : 'Auto Accessories'}</Button>)}
          {canRestoreStoreStocktake && storeStocktakeRestoreCount > 0 && !storeStocktakeRestored && <Button type="button" size="sm" variant="outline" onClick={restoreStoreStocktake} disabled={isRestoringStoreStocktake} className="rounded-full text-[10px] font-bold uppercase tracking-widest" aria-label={`Restore ${storeStocktakeRestoreCount} Store stocktake products`}>{isRestoringStoreStocktake ? 'Restoring…' : `Restore ${storeStocktakeRestoreCount} stocktake products`}</Button>}
        </div>}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4 mb-6 md:mb-8 ua-metric-strip">
           <MetricMiniCard title="Total Items" value={stats.total.toString()} sub={`${stats.archivedCount} Archived`} icon={Boxes} />
           <MetricMiniCard title="Stock Value" value={`KES ${stats.totalValue.toLocaleString()}`} sub="Retail Valuation" icon={DollarSign} color="text-emerald-600" />
           <MetricMiniCard
             title="Actual Stock Value"
             value={`KES ${stats.actualStockValue.toLocaleString()}`}
             sub={stats.missingCostCount > 0 ? `At cost · ${stats.missingCostCount} items missing cost` : 'AT COST PRICE'}
             icon={Wallet}
             color="text-blue-600"
             ariaLabel={`Actual stock value at cost price, KES ${stats.actualStockValue.toLocaleString()}`}
           />
           <MetricMiniCard title="Margin %" value={stats.totalValue > 0 ? `${Math.round((stats.estProfit / stats.totalValue) * 100)}%` : '0%'} sub={`Cost: KES ${stats.totalCost.toLocaleString()}`} icon={TrendingUp} />
           <MetricMiniCard 
             title="Low Stock" 
             value={stats.lowStock.toString()} 
             sub="Reorder Alert" 
             icon={AlertTriangle} 
             color={stats.lowStock > 0 ? "text-amber-500" : "text-green-500"} 
             onClick={handlePrintLowStock} 
           />
           <MetricMiniCard 
             title="Out of Stock" 
             value={stats.outOfStock.toString()} 
             sub="Zero Balance" 
             icon={PackageX} 
             color={stats.outOfStock > 0 ? "text-red-500" : "text-green-500"} 
             onClick={handlePrintOutOfStock} 
           />
        </div>

        {canDeleteProduct && selectedItemIds.length > 0 && !deleteTarget && !bulkDeleteOpen && (
          <div className="flex flex-wrap items-center gap-3 px-2 mb-4">
            <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">{selectedItemIds.length} selected</span>
            <Button type="button" variant="destructive" onClick={() => { setBulkDeleteOpen(true); setDeleteConfirmName(''); setDeleteError(''); }} className="h-10 px-4 rounded-xl text-[10px] font-black uppercase tracking-widest gap-2">
              <Trash2 className="w-4 h-4" /> Delete selected
            </Button>
          </div>
        )}

        {(deleteTarget || bulkDeleteOpen) && (
          <div className="p-4 rounded-xl border border-red-200 bg-red-50/50 space-y-3 mb-4" role="alertdialog" aria-label="Confirm permanent delete">
            <p className="text-xs font-bold text-red-900">
              {bulkDeleteOpen
                ? `Permanently delete ${selectedItemIds.length} selected products? This cannot be undone.`
                : `Permanently delete "${deleteTarget?.name}"? This cannot be undone.`}
            </p>
            <p className="text-[11px] text-red-700">
              Financial history (orders, order lines, commissions, payments) is never deleted — order snapshots keep the product name and price. This deletion is recorded in the admin action log with a snapshot of the product row.
            </p>
            {!bulkDeleteOpen && (
              deleteImpact ? (
                <ul className="text-[11px] text-red-800 space-y-0.5">
                  <li>Order headers referencing this product: {deleteImpact.orderHeaders}</li>
                  <li>Order lines: {deleteImpact.orderItemRows}</li>
                  <li>Stock movements: {deleteImpact.stockChanges}</li>
                  <li>Commission ledger entries: {deleteImpact.ledgerEntries}</li>
                  <li>Price history entries: {deleteImpact.priceHistory}</li>
                </ul>
              ) : (
                <p className="text-[11px] text-red-700">Loading impact summary…</p>
              )
            )}
            {deleteError && <p className="text-[11px] font-bold text-red-700">{deleteError}</p>}
            <div className="space-y-1">
              <Label className="text-[9px] font-black uppercase text-red-800">
                {bulkDeleteOpen ? 'Type "DELETE" to confirm:' : `Type "${deleteTarget?.name}" to confirm:`}
              </Label>
              <Input
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
                placeholder={bulkDeleteOpen ? 'DELETE' : deleteTarget?.name}
                className="h-10 bg-white border-red-300 rounded-lg text-xs font-bold max-w-sm"
                autoFocus
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="destructive"
                disabled={deleteBusy || (bulkDeleteOpen
                  ? deleteConfirmName.trim() !== 'DELETE'
                  : !deleteTarget || deleteConfirmName.trim().toLowerCase() !== String(deleteTarget.name || '').trim().toLowerCase())}
                onClick={() => void confirmDeleteProducts()}
                className="h-10 text-[10px] font-black uppercase rounded-lg"
              >
                {deleteBusy && <RefreshCcw className="w-3.5 h-3.5 animate-spin mr-1" />}
                Permanently delete
              </Button>
              <Button type="button" variant="outline" disabled={deleteBusy} onClick={closeDelete} className="h-10 text-[10px] font-bold uppercase rounded-lg">
                Cancel
              </Button>
            </div>
          </div>
        )}

        <div className="ua-inventory-toolbar flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-white p-4 rounded-[2rem] shadow-sm border border-zinc-100 mb-4">
          <div className="flex flex-col sm:flex-row items-center gap-3 flex-1">
             <div className="relative w-full sm:w-80">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input placeholder={`Search ${activeUnitTab.toLowerCase()}...`} value={searchTerm} onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }} className="pl-12 h-12 md:h-14 bg-zinc-50 border-none rounded-2xl font-bold w-full" />
             </div>

             <div className="flex gap-2 w-full sm:w-auto">
                <Select value={stockStatusFilter} onValueChange={(v: any) => { setStockStatusFilter(v); setCurrentPage(1); }}>
                  <SelectTrigger className="h-12 md:h-14 bg-zinc-50 border-none rounded-2xl px-5 text-[9px] md:text-[10px] font-black uppercase flex-1 sm:w-44">
                    <div className="flex items-center gap-2"><Filter className="w-3.5 h-3.5 text-zinc-400" /><SelectValue /></div>
                  </SelectTrigger>
                  <SelectContent className="rounded-2xl border-none shadow-2xl">
                    <SelectItem value="ALL" className="text-[10px] font-black uppercase">All Statuses ({stats.total})</SelectItem>
                    <SelectItem value="IN_STOCK" className="text-[10px] font-black uppercase text-green-600">In Stock</SelectItem>
                    <SelectItem value="LOW" className="text-[10px] font-black uppercase text-amber-600">Low Stock ({stats.lowStock})</SelectItem>
                    <SelectItem value="OUT" className="text-[10px] font-black uppercase text-red-600">Out of Stock ({stats.outOfStock})</SelectItem>
                    <SelectItem value="NEEDS_PRICE" className="text-[10px] font-black uppercase text-amber-600">Needs Price ({stats.needsPriceCount})</SelectItem>
                    <SelectItem value="NEEDS_STOCK" className="text-[10px] font-black uppercase text-blue-600">Needs Stock ({stats.needsStockCount})</SelectItem>
                    <SelectItem value="NEEDS_REVIEW" className="text-[10px] font-black uppercase text-purple-600">Needs Review ({stats.needsReviewCount})</SelectItem>
                    <SelectItem value="MISSING_IMAGE" className="text-[10px] font-black uppercase text-zinc-500">Missing Image ({stats.missingImageCount})</SelectItem>
                    <SelectItem value="ARCHIVED" className="text-[10px] font-black uppercase text-zinc-400">Archived ({stats.archivedCount})</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={sortBy} onValueChange={(v: any) => { setSortBy(v); setCurrentPage(1); }}>
                  <SelectTrigger className="h-12 md:h-14 bg-zinc-50 border-none rounded-2xl px-5 text-[9px] md:text-[10px] font-black uppercase flex-1 sm:w-48">
                    <div className="flex items-center gap-2"><ArrowUpDown className="w-3.5 h-3.5 text-zinc-400" /><SelectValue /></div>
                  </SelectTrigger>
                  <SelectContent className="rounded-2xl border-none shadow-2xl">
                    <SelectItem value="name_asc" className="text-[10px] font-black uppercase">Name (A-Z)</SelectItem>
                    <SelectItem value="price_desc" className="text-[10px] font-black uppercase">Price (High-Low)</SelectItem>
                    <SelectItem value="stock_desc" className="text-[10px] font-black uppercase">Stock (High-Low)</SelectItem>
                  </SelectContent>
                </Select>
             </div>
          </div>

          <div className="ua-inventory-actions flex flex-wrap items-center gap-2">
            {activeUnitTab !== 'CARWASH' && (
              <Button variant="outline" onClick={() => openWorkflow('transfer')} className="h-12 md:h-14 px-4 rounded-2xl border-zinc-100 text-[9px] font-black uppercase tracking-widest gap-2 bg-white flex-1 sm:flex-none">
                 <ArrowLeftRight className="w-4 h-4 text-blue-600" /> <span className="hidden sm:inline">Transfer</span>
              </Button>
            )}
            
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-12 md:h-14 px-4 rounded-2xl border-zinc-100 text-[9px] font-black uppercase tracking-widest gap-2 bg-white flex-1 sm:flex-none">
                  <Printer className="w-4 h-4 text-primary" /> <span className="hidden sm:inline">Print Stock Reports</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56 rounded-2xl border-none shadow-2xl p-2">
                 <DropdownMenuItem onClick={handlePrintLowStock} className="rounded-xl gap-3 py-3 cursor-pointer">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <span className="text-[10px] font-black uppercase">Low Stock Report</span>
                 </DropdownMenuItem>
                 <DropdownMenuItem onClick={handlePrintOutOfStock} className="rounded-xl gap-3 py-3 cursor-pointer">
                    <PackageX className="w-4 h-4 text-red-500" />
                    <span className="text-[10px] font-black uppercase">Out of Stock Report</span>
                 </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button variant="outline" onClick={handleExportCSV} className="h-12 md:h-14 px-4 rounded-2xl border-zinc-100 text-[9px] font-black uppercase tracking-widest gap-2 bg-white flex-1 sm:flex-none">
               <FileDown className="w-4 h-4 text-emerald-600" /> <span className="hidden sm:inline">Export</span>
            </Button>
            <Button variant="outline" onClick={() => openWorkflow('import')} className="h-12 md:h-14 px-4 rounded-2xl border-zinc-100 text-[9px] font-black uppercase tracking-widest gap-2 bg-white flex-1 sm:flex-none">
               <Upload className="w-4 h-4 text-emerald-600" /> <span className="hidden sm:inline">Import</span>
            </Button>
            <Button onClick={() => { resetForms(); activeUnitTab === 'CARWASH' ? openWorkflow('service') : (setUnit(activeUnitTab), setDepartment(activeUnitTab === 'LOUNGE' ? 'LOUNGE' : selectedDepartmentFilter === 'AUTO_ACCESSORIES' ? 'AUTO_ACCESSORIES' : 'STORE'), openWorkflow('product')); }} className="h-12 md:h-14 px-6 bg-zinc-900 text-white font-black uppercase text-[10px] tracking-widest rounded-2xl shadow-xl gap-2 flex-1 sm:flex-none">
              <Plus className="w-4 h-4" /> Add {activeUnitTab === 'CARWASH' ? 'Service' : 'Item'}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-2 mb-4">
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={() => { setStockStatusFilter('ALL'); setCurrentPage(1); }}
            className={cn("h-7 px-3 rounded-full text-[9px] font-black uppercase tracking-wider", stockStatusFilter === 'ALL' ? "bg-zinc-900 text-white" : "bg-white text-zinc-500 hover:bg-zinc-100 border border-zinc-200")}
          >
            All ({stats.total})
          </Button>
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={() => { setStockStatusFilter('NEEDS_PRICE'); setCurrentPage(1); }}
            className={cn("h-7 px-3 rounded-full text-[9px] font-black uppercase tracking-wider", stockStatusFilter === 'NEEDS_PRICE' ? "bg-amber-600 text-white" : "bg-white text-amber-600 hover:bg-amber-50 border border-amber-200")}
          >
            Needs Price ({stats.needsPriceCount})
          </Button>
          {activeUnitTab !== 'CARWASH' && (
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={() => { setStockStatusFilter('NEEDS_STOCK'); setCurrentPage(1); }}
              className={cn("h-7 px-3 rounded-full text-[9px] font-black uppercase tracking-wider", stockStatusFilter === 'NEEDS_STOCK' ? "bg-blue-600 text-white" : "bg-white text-blue-600 hover:bg-blue-50 border border-blue-200")}
            >
              Needs Stock ({stats.needsStockCount})
            </Button>
          )}
          <Button 
            variant="ghost" 
            size="sm" 
            onClick={() => { setStockStatusFilter('NEEDS_REVIEW'); setCurrentPage(1); }}
            className={cn("h-7 px-3 rounded-full text-[9px] font-black uppercase tracking-wider", stockStatusFilter === 'NEEDS_REVIEW' ? "bg-purple-600 text-white" : "bg-white text-purple-600 hover:bg-purple-50 border border-purple-200")}
          >
            Needs Review ({stats.needsReviewCount})
          </Button>
          {stats.lowStock > 0 && (
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={() => { setStockStatusFilter('LOW'); setCurrentPage(1); }}
              className={cn("h-7 px-3 rounded-full text-[9px] font-black uppercase tracking-wider", stockStatusFilter === 'LOW' ? "bg-amber-500 text-white" : "bg-white text-amber-500 hover:bg-amber-50 border border-amber-200")}
            >
              Low Stock ({stats.lowStock})
            </Button>
          )}
          {stats.outOfStock > 0 && (
            <Button 
              variant="ghost" 
              size="sm" 
              onClick={() => { setStockStatusFilter('OUT'); setCurrentPage(1); }}
              className={cn("h-7 px-3 rounded-full text-[9px] font-black uppercase tracking-wider", stockStatusFilter === 'OUT' ? "bg-red-500 text-white" : "bg-white text-red-500 hover:bg-red-50 border border-red-200")}
            >
              Out of Stock ({stats.outOfStock})
            </Button>
          )}
        </div>

        <Card className="ua-inventory-table border-none shadow-sm rounded-[2.5rem] overflow-hidden bg-white border border-zinc-100">
          <CardContent className="p-0 overflow-x-auto no-scrollbar">
            <Table className="min-w-[900px]">
              <TableHeader className="bg-zinc-50/50">
                <TableRow className="hover:bg-transparent border-zinc-100">
                  <TableHead className="pl-6 w-12 h-16">
                    <button onClick={toggleSelectAll} className="p-1 text-zinc-400">
                      {selectedItemIds.length > 0 && selectedItemIds.length === paginatedInventory.length ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4" />}
                    </button>
                  </TableHead>
                  <TableHead className="h-16 text-[10px] uppercase font-black tracking-widest text-zinc-400">Description</TableHead>
                  <TableHead className="h-16 text-[10px] uppercase font-black tracking-widest text-zinc-400">Class</TableHead>
                  <TableHead className="h-16 text-[10px] uppercase font-black tracking-widest text-zinc-400">Service Type</TableHead>
                  <TableHead className="h-16 text-[10px] uppercase font-black tracking-widest text-right text-zinc-400">Price</TableHead>
                  <TableHead className="h-16 text-[10px] uppercase font-black tracking-widest text-right text-zinc-400">Stock</TableHead>
                  <TableHead className="h-16 text-[10px] uppercase font-black tracking-widest text-right text-zinc-400">Valuation</TableHead>
                  <TableHead className="pr-8 h-16 text-[10px] uppercase font-black tracking-widest text-right text-zinc-400">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {inventoryLoading || inventory === null ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-40 text-center">
                      <div role="status" aria-live="polite" className="flex flex-col items-center justify-center gap-3 text-zinc-400">
                        <span className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-200 border-t-primary" />
                        <span className="text-[10px] font-bold uppercase tracking-widest">Loading inventory records…</span>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : inventoryError ? (
                  <TableRow><TableCell colSpan={8} className="h-32 text-center text-xs font-semibold text-red-600">Inventory could not be loaded. Check the database connection and reload.</TableCell></TableRow>
                ) : paginatedInventory.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="h-32 text-center text-xs font-semibold text-zinc-400">No inventory items match this view.</TableCell></TableRow>
                ) : paginatedInventory.map((item) => {
                  const isSelected = selectedItemIds.includes(item.id!);
                  const isLow = item.unit !== 'CARWASH' && (item.stockLevel || 0) <= (item.minStock || 0) && (item.stockLevel || 0) > 0;
                  const isOut = item.unit !== 'CARWASH' && (item.stockLevel || 0) === 0;

                  return (
                    <TableRow key={item.id} className={cn("border-zinc-50 transition-colors", isSelected && "bg-orange-50/40", item.archived && "opacity-60")}>
                      <TableCell className="pl-6 py-5">
                        <button onClick={() => toggleSelectItem(item.id!)} className="p-1 text-zinc-300 hover:text-primary">
                          {isSelected ? <CheckSquare className="w-4 h-4 text-primary" /> : <Square className="w-4 h-4" />}
                        </button>
                      </TableCell>
                      <TableCell className="py-5">
                        <div className="flex items-center gap-4">
                          <div className="w-10 h-10 md:w-12 md:h-12 rounded-[1rem] flex items-center justify-center border border-zinc-100 bg-zinc-50 overflow-hidden shrink-0 shadow-inner">
                {inventoryImage(item) ? <img src={inventoryImage(item)} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = '/assets/logo.png'; }} className="w-full h-full object-cover" alt="" /> : <Package className="w-5 h-5 text-zinc-200" />}
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs md:text-sm font-black text-zinc-900 uppercase block truncate max-w-[200px]">{item.name}</span>
                            <span className="text-[8px] font-bold text-zinc-400 uppercase tracking-widest">{item.barcode || 'NO CODE'}</span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell><Badge variant="outline" className="text-[7px] md:text-[8px] font-black uppercase border-zinc-200 px-2">{item.category}</Badge></TableCell>
                      <TableCell>{item.unit === 'CARWASH' ? <Badge variant="secondary" className="text-[7px] md:text-[8px] font-black uppercase">{resolveCarwashServiceType(item.serviceType)}</Badge> : <span className="text-zinc-300">—</span>}</TableCell>
                      <TableCell className="text-right">
                        {editingPriceId === item.id ? (
                          <div className="flex items-center justify-end gap-1">
                            <Input
                              type="number"
                              value={inlinePriceVal}
                              onChange={(e) => setInlinePriceVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const val = inlinePriceVal.trim() !== '' ? Math.max(0, parseFloat(inlinePriceVal)) : null;
                                  handleQuickPriceUpdate(item, val);
                                  setEditingPriceId(null);
                                } else if (e.key === 'Escape') {
                                  setEditingPriceId(null);
                                }
                              }}
                              onBlur={() => {
                                const val = inlinePriceVal.trim() !== '' ? Math.max(0, parseFloat(inlinePriceVal)) : null;
                                handleQuickPriceUpdate(item, val);
                                setEditingPriceId(null);
                              }}
                              autoFocus
                              className="h-8 w-24 text-right text-xs font-bold"
                            />
                          </div>
                        ) : (
                          <button
                            onClick={() => { setEditingPriceId(item.id!); setInlinePriceVal(item.price?.toString() ?? ''); }}
                            className="group/p inline-flex items-center justify-end gap-1 hover:text-primary transition-colors text-right"
                            title="Click to edit price"
                          >
                            <span className={cn("text-xs md:text-sm font-black", item.price === null || item.price === undefined ? "text-amber-600 font-semibold italic" : "text-zinc-900")}>
                              {item.price !== null && item.price !== undefined ? `KES ${item.price.toLocaleString()}` : "Set Price"}
                            </span>
                            <Edit2 className="w-3 h-3 text-zinc-300 group-hover/p:text-primary opacity-0 group-hover/p:opacity-100 transition-opacity" />
                          </button>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                         <div className="flex flex-col items-end gap-1">
                            <div className="flex items-center justify-end gap-1.5">
                              {item.unit !== 'CARWASH' && (
                                <button onClick={() => handleQuickStockAdjust(item, -1)} className="w-6 h-6 rounded-md bg-zinc-100 text-zinc-500 flex items-center justify-center hover:bg-zinc-200"><Minus className="w-3 h-3" /></button>
                              )}
                              <span className={cn("text-xs md:text-sm font-black min-w-[24px] text-center", isOut ? "text-red-500" : isLow ? "text-amber-500" : "text-zinc-900")}>
                                {item.unit === 'CARWASH' ? 'INF' : (item.stockLevel !== null && item.stockLevel !== undefined ? item.stockLevel : 'Unset')}
                              </span>
                              {item.unit !== 'CARWASH' && (
                                <button onClick={() => handleQuickStockAdjust(item, 1)} className="w-6 h-6 rounded-md bg-zinc-100 text-zinc-500 flex items-center justify-center hover:bg-zinc-200"><Plus className="w-3 h-3" /></button>
                              )}
                            </div>
                            {item.stockLevel === null && <Badge className="bg-amber-100 text-amber-800 border-none text-[6px] font-black uppercase px-1 h-3">Uncounted</Badge>}
                            {isOut && <Badge className="bg-red-500 text-white border-none text-[6px] font-black uppercase px-1 h-3 animate-pulse">Out of Stock</Badge>}
                         </div>
                      </TableCell>
                      <TableCell className="text-right font-black text-zinc-500 text-xs">
                        {item.unit === 'CARWASH' ? 'KES 0' : (item.price !== null && item.stockLevel !== null ? `KES ${((item.price || 0) * (item.stockLevel || 0)).toLocaleString()}` : '—')}
                      </TableCell>
                      <TableCell className="text-right pr-8">
                        <div className="flex items-center justify-end gap-1">
                          <Button onClick={() => openDetails(item)} variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-primary"><Info className="w-4 h-4" /></Button>
                          <Button onClick={() => openEdit(item)} variant="ghost" size="icon" className="h-8 w-8 text-zinc-400 hover:text-zinc-900"><Edit2 className="w-4 h-4" /></Button>
                          <Button onClick={() => handleToggleArchive(item)} variant="ghost" size="icon" className={cn("h-8 w-8", item.archived ? "text-emerald-500" : "text-zinc-200")}><Archive className="w-4 h-4" /></Button>
                          {canDeleteProduct && (
                            <Button onClick={() => void openDelete(item)} variant="ghost" size="icon" aria-label={`Permanently delete ${item.name}`} className="h-8 w-8 text-zinc-200 hover:text-red-600 hover:bg-red-50"><Trash2 className="w-4 h-4" /></Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            {totalPages > 1 && (
              <div className="flex items-center justify-between px-8 py-4 bg-white border-t border-zinc-50">
                 <p className="text-[10px] font-black uppercase text-zinc-400">Page {currentPage} of {totalPages}</p>
                 <div className="flex gap-2">
                   <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage(p => Math.max(1, p - 1))} className="h-9 px-4 rounded-lg text-[9px] font-black uppercase tracking-widest"><ChevronLeft className="w-4 h-4 mr-1" /> Prev</Button>
                   <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} className="h-9 px-4 rounded-lg text-[9px] font-black uppercase tracking-widest">Next <ChevronRight className="w-4 h-4 ml-1" /></Button>
                 </div>
              </div>
            )}
          </CardContent>
        </Card>
      </Tabs>

      </div>
    );
  }

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-white text-zinc-900">
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white/95 px-4 py-3 backdrop-blur md:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Button type="button" variant="outline" onClick={cancelWorkflow} className="h-11 w-11 shrink-0 rounded-xl p-0" aria-label="Back to inventory">
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-400">Inventory workspace</p>
            <h1 className="truncate text-lg font-black uppercase tracking-tight md:text-xl">
              {activeWorkflow === 'product' ? (editingItem ? 'Edit product' : 'Add product') :
               activeWorkflow === 'service' ? 'Service definition' :
               activeWorkflow === 'transfer' ? 'Stock transfer' :
               activeWorkflow === 'import' ? 'Bulk data import' :
               activeWorkflow === 'details' ? 'Product details' : 'Report preview'}
            </h1>
          </div>
        </div>
        <span className="hidden text-xs font-semibold text-zinc-400 md:block">Full-page workspace</span>
      </header>

      <main className="mx-auto w-full max-w-5xl px-4 py-5 pb-28 md:px-8 md:py-8">
        {activeWorkflow === 'product' && (
          <form onSubmit={handleSaveProduct} className="space-y-6">
            <section className="rounded-2xl border border-zinc-200 bg-white p-4 md:p-6">
              <div className="mb-5">
                <h2 className="text-base font-black uppercase">Product information</h2>
                <p className="mt-1 text-sm text-zinc-500">Add the item details and upload its product photograph.</p>
              </div>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="md:col-span-2">
                  <ImageUpload onUploadComplete={setImageUrl} defaultValue={imageUrl} label="Product photography" category={activeUnitTab.toLowerCase()} />
                </div>
                <div className="space-y-2">
                  <Label>Product name</Label>
                  <Input value={name} onChange={e => setName(e.target.value)} placeholder="Full product name" className="h-12" required />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <Label>Description</Label>
                  <Textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Optional product details for customers and staff" className="min-h-24" maxLength={2000} />
                </div>
                <div className="space-y-2">
                  <Label>Retail category</Label>
                  <Select value={category} onValueChange={setCategory} required>
                    <SelectTrigger className="h-12"><SelectValue placeholder="Select category" /></SelectTrigger>
                    <SelectContent>{(unit === 'STORE' ? DEPARTMENT_CATEGORIES[department === 'AUTO_ACCESSORIES' ? 'AUTO_ACCESSORIES' : 'STORE'] : CATEGORIES).map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>SKU / Barcode</Label>
                  <Input value={barcode} onChange={e => setBarcode(e.target.value)} placeholder="Scan or enter code" className="h-12 font-mono" />
                </div>
                <div className="space-y-2">
                  <Label>Business unit</Label>
                  <Select value={unit} onValueChange={(v: BusinessUnit) => { setUnit(v); setDepartment(v === 'LOUNGE' ? 'LOUNGE' : selectedDepartmentFilter === 'AUTO_ACCESSORIES' ? 'AUTO_ACCESSORIES' : 'STORE'); }}>
                    <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="STORE">Retail shop</SelectItem>
                      <SelectItem value="LOUNGE">Lounge</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {unit === 'STORE' && <div className="space-y-2">
                  <Label>Product department</Label>
                  {isSuperAdmin || profile?.role === 'ADMIN' ? <Select value={department === 'AUTO_ACCESSORIES' ? department : 'STORE'} onValueChange={(value: ProductDepartment) => { setDepartment(value); setCategory(''); }}>
                    <SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="STORE">Store</SelectItem><SelectItem value="AUTO_ACCESSORIES">Auto Accessories</SelectItem></SelectContent>
                  </Select> : <div className="flex h-12 items-center rounded-md border px-3 text-sm text-zinc-600">{department === 'AUTO_ACCESSORIES' ? 'Auto Accessories' : 'Store'}</div>}
                </div>}
                <div className="space-y-2">
                  <Label>Sale price (KES)</Label>
                  <Input type="number" min="0" step="0.01" value={price} onChange={e => setPrice(e.target.value)} className="h-12" required />
                </div>
                <div className="space-y-2">
                  <Label>Cost price (KES)</Label>
                  <Input type="number" min="0" step="0.01" value={costPrice} onChange={e => setCostPrice(e.target.value)} className="h-12" />
                </div>
                <div className="space-y-2">
                  <Label>Opening stock</Label>
                  <Input type="number" min="0" value={stockLevel} onChange={e => setStockLevel(e.target.value)} className="h-12" required />
                </div>
                <div className="space-y-2">
                  <Label>Minimum stock threshold</Label>
                  <Input type="number" min="0" value={minStock} onChange={e => setMinStock(e.target.value)} className="h-12" required />
                </div>
              </div>
            </section>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={cancelWorkflow} className="h-12 sm:min-w-36">Cancel</Button>
              <Button type="submit" disabled={isSubmitting} className="h-12 bg-zinc-900 px-8 text-white sm:min-w-56">{isSubmitting ? 'Saving…' : editingItem ? 'Save product changes' : 'Create product'}</Button>
            </div>
          </form>
        )}

        {activeWorkflow === 'service' && (
          <form onSubmit={handleSaveService} className="space-y-6">
            <section className="rounded-2xl border border-zinc-200 p-4 md:p-6">
              <h2 className="mb-1 text-base font-black uppercase">Service configuration</h2>
              <p className="mb-5 text-sm text-zinc-500">Configure the service, price and commission settings.</p>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="md:col-span-2"><ImageUpload onUploadComplete={setServiceImageUrl} defaultValue={serviceImageUrl} label="Service illustration" category="carwash" /></div>
                <div className="space-y-2 md:col-span-2"><Label>Service name</Label><Input value={serviceName} onChange={e => setServiceName(e.target.value)} placeholder="e.g. Executive Interior Detailing" className="h-12" required /></div>
                <div className="space-y-2"><Label>Service Type</Label><Select value={serviceType} onValueChange={(value: CarwashServiceType) => setServiceType(value)}><SelectTrigger className="h-12"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="vehicle">Vehicle</SelectItem><SelectItem value="carpet">Carpet</SelectItem></SelectContent></Select></div>
                <div className="space-y-2"><Label>Base price (KES)</Label><Input type="number" min="0" value={servicePrice} onChange={e => setServicePrice(e.target.value)} className="h-12" required /></div>
                <div className="space-y-2"><Label>Standard commission (%)</Label><Input type="number" min="0" max="100" value={serviceCommission} onChange={e => setServiceCommission(e.target.value)} className="h-12" required /></div>
                <div className="space-y-2"><Label>Night shift commission (%)</Label><Input type="number" min="0" max="100" value={serviceCommissionNight} onChange={e => setServiceCommissionNight(e.target.value)} className="h-12" required /></div>
              </div>
            </section>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={cancelWorkflow} className="h-12 sm:min-w-36">Cancel</Button>
              <Button type="submit" disabled={isSubmitting} className="h-12 bg-zinc-900 px-8 text-white sm:min-w-56">{isSubmitting ? 'Saving…' : 'Save service'}</Button>
            </div>
          </form>
        )}

        {activeWorkflow === 'transfer' && (
          <section className="space-y-6 rounded-2xl border border-zinc-200 p-4 md:p-6">
            <div><h2 className="text-base font-black uppercase">Move stock between units</h2><p className="mt-1 text-sm text-zinc-500">Select the source item, destination and quantity.</p></div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2"><Label>Product to transfer</Label><Select value={transferItemId} onValueChange={setTransferItemId}><SelectTrigger className="h-12"><SelectValue placeholder="Select product" /></SelectTrigger><SelectContent>{inventory?.filter(i => i.unit === activeUnitTab && i.stockLevel > 0).map(i => <SelectItem key={i.id} value={i.id!}>{i.name} ({i.stockLevel} available)</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><Label>Destination unit</Label><Select value={transferTargetUnit} onValueChange={(v: BusinessUnit) => setTransferTargetUnit(v)}><SelectTrigger className="h-12"><SelectValue /></SelectTrigger><SelectContent>{(['STORE', 'LOUNGE'] as BusinessUnit[]).filter(u => u !== activeUnitTab).map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent></Select></div>
              <div className="space-y-2"><Label>Quantity</Label><Input type="number" min="1" value={transferQuantity} onChange={e => setTransferQuantity(e.target.value)} className="h-12" /></div>
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button variant="outline" onClick={cancelWorkflow} className="h-12 sm:min-w-36">Cancel</Button><Button onClick={handleExecuteTransfer} disabled={isSubmitting || !transferItemId} className="h-12 bg-zinc-900 px-8 text-white sm:min-w-56">Execute transfer</Button></div>
          </section>
        )}

        {activeWorkflow === 'import' && (
          <section className="space-y-6 rounded-2xl border border-zinc-200 p-4 md:p-6">
            <div><h2 className="text-base font-black uppercase">Import inventory records</h2><p className="mt-1 text-sm text-zinc-500">Paste comma-separated values with a header row. Existing inventory records are not overwritten.</p></div>
            <div className="space-y-2"><Label>CSV data (Name, Category, Price, Stock)</Label><Textarea value={csvData} onChange={e => setCsvData(e.target.value)} placeholder="name,category,price,stockLevel,minStock,barcode" className="min-h-[280px] font-mono text-sm" /><p className="text-xs text-zinc-500">Include a header row. Supported fields: name, category, price, costPrice, stockLevel, minStock, barcode and unit.</p></div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button variant="outline" onClick={cancelWorkflow} className="h-12 sm:min-w-36">Cancel</Button><Button onClick={handleBulkImport} disabled={isSubmitting || !csvData.trim()} className="h-12 bg-zinc-900 px-8 text-white sm:min-w-56">{isSubmitting ? 'Importing…' : 'Import records'}</Button></div>
          </section>
        )}

        {activeWorkflow === 'details' && editingItem && (
          <section className="space-y-6 rounded-2xl border border-zinc-200 p-4 md:p-6">
            <div className="flex flex-col gap-5 sm:flex-row">
              <div className="flex h-36 w-36 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50">
                {inventoryImage(editingItem) ? <img src={inventoryImage(editingItem)} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = '/assets/logo.png'; }} alt={editingItem.name} className="h-full w-full object-contain p-2" /> : <Package className="h-10 w-10 text-zinc-300" />}
              </div>
              <div className="min-w-0"><h2 className="text-xl font-black uppercase">{editingItem.name}</h2><p className="mt-1 text-sm text-zinc-500">{editingItem.category} · {editingItem.unit}</p><p className="mt-4 text-2xl font-black">{editingItem.price !== null && editingItem.price !== undefined ? `KES ${editingItem.price.toLocaleString()}` : 'Price on Request'}</p><p className="mt-1 text-xs text-zinc-500">Barcode: {editingItem.barcode || 'Not set'}</p></div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <div className="rounded-xl bg-zinc-50 p-4"><p className="text-xs text-zinc-500">Stock on hand</p><p className="mt-1 text-xl font-black">{editingItem.unit === 'CARWASH' ? 'Unlimited' : editingItem.stockLevel}</p></div>
              <div className="rounded-xl bg-zinc-50 p-4"><p className="text-xs text-zinc-500">Minimum stock</p><p className="mt-1 text-xl font-black">{editingItem.minStock}</p></div>
              <div className="rounded-xl bg-zinc-50 p-4"><p className="text-xs text-zinc-500">Units sold</p><p className="mt-1 text-xl font-black">{isFetchingAnalytics ? '…' : productAnalytics?.totalSold ?? 0}</p></div>
              <div className="rounded-xl bg-zinc-50 p-4"><p className="text-xs text-zinc-500">Sales revenue</p><p className="mt-1 text-xl font-black">KES {(productAnalytics?.totalRevenue ?? 0).toLocaleString()}</p></div>
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end"><Button variant="outline" onClick={cancelWorkflow} className="h-12 sm:min-w-36">Back to inventory</Button><Button onClick={() => openEdit(editingItem)} className="h-12 bg-zinc-900 px-8 text-white sm:min-w-40">Edit item</Button></div>
          </section>
        )}

        {activeWorkflow === 'report' && (
          <div className="mx-auto w-full max-w-2xl rounded-2xl border border-zinc-200 bg-white p-3 md:p-6">
            <ReceiptPreview data={previewReport} onClose={cancelWorkflow} className="w-full" />
          </div>
        )}
      </main>
    </div>
  );
}

function MetricMiniCard({ title, value, sub, icon: Icon, color = "text-zinc-900", onClick, ariaLabel }: any) {
  return (
    <Card onClick={onClick} role={ariaLabel ? "group" : undefined} aria-label={ariaLabel} className={cn("border-none shadow-sm rounded-[2rem] bg-white p-5 md:p-6 border border-zinc-100 group hover:bg-zinc-50 transition-colors text-left", onClick && "cursor-pointer active:scale-[0.98]")}>
      <div className="flex items-center justify-between mb-3">
         <div className="flex items-center gap-3">
            <Icon className={cn("w-4 h-4 md:w-5 md:h-5", color)} />
            <p className="text-[9px] md:text-[10px] font-black text-zinc-400 uppercase tracking-widest">{title}</p>
         </div>
         {onClick && <ChevronRight className="w-3.5 h-3.5 text-zinc-200 group-hover:text-primary transition-all" />}
      </div>
      <h3 title={String(value)} className="text-xl sm:text-2xl xl:text-[1.65rem] font-black font-headline tracking-tighter leading-tight break-words">{value}</h3>
      <p title={sub ? String(sub) : undefined} className="text-[8px] md:text-[9px] font-bold text-zinc-400 uppercase tracking-widest mt-1 break-words">{sub}</p>
    </Card>
  );
}
