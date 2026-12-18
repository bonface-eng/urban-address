'use client';

import React, { useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import {
  Printer, FileText, RefreshCcw, Edit2, Maximize2, X,
  RotateCcw, Ruler, ZoomIn, ZoomOut, Share2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { HardwareService } from '@/lib/hardware-service';
import { toast } from '@/hooks/use-toast';
import { generateReceiptTxt } from '@/lib/receipt-utils';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { useReceiptSettings } from '@/hooks/use-receipt-settings';
import { useRouter } from 'next/navigation';
import { accountNumberForBusiness, BUSINESS_CONTACT, PAYMENT_CONFIG, SYSTEM_CONFIG } from '@/lib/config';
import { useDb, useCollection, useMemoSupabase } from '@/lib/data';
import { collection, query, orderBy } from '@/lib/db';
import { BusinessBranch } from '@/lib/types';

interface ReceiptPreviewProps {
  data: any;
  onClose?: () => void;
  className?: string;
  onPrint?: () => void;
}

type PaperWidth = 58 | 80;

export function ReceiptPreview({ data, onClose, className, onPrint }: ReceiptPreviewProps) {
  const [isPrinting, setIsPrinting] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(80);
  const [zoom, setZoom] = useState(100);
  const { settings } = useReceiptSettings();
  const router = useRouter();

  // Branch resolution from Branches & Locations
  const firestore = useDb();
  const branchesQuery = useMemoSupabase(() => {
    if (!firestore) return null;
    return query(collection(firestore, 'branches'), orderBy('createdAt', 'asc'));
  }, [firestore]);
  const { data: branches } = useCollection<BusinessBranch>(branchesQuery);

  const matchedBranch = useMemo(() => {
    if (!branches?.length) return null;
    if (data?.branchId) {
      const byId = branches.find(b => b.id === data.branchId);
      if (byId) return byId;
    }
    const primary = branches.find(b => b.isPrimary && b.status === 'ACTIVE');
    if (primary) return primary;
    const active = branches.find(b => b.status === 'ACTIVE');
    return active || branches[0] || null;
  }, [branches, data?.branchId]);

  const resolvedBranchName = (data?.branchName || matchedBranch?.name || settings?.branchName || 'NAKA CENTER BRANCH').toUpperCase();
  const resolvedLocation = (
    matchedBranch?.location?.town && matchedBranch?.location?.country
      ? `${matchedBranch.location.town}, ${matchedBranch.location.country}`
      : (settings?.location || 'NAKURU, KENYA')
  ).toUpperCase();
  const resolvedPhone = BUSINESS_CONTACT.PHONE;
  const resolvedLegalEntity = (settings?.legalEntityName || SYSTEM_CONFIG.BUSINESS.LEGAL_NAME || 'URBAN AUTO EXPRESS LTD').toUpperCase();

  const isUnpaid = data?.status === 'PENDING' || !data?.status || data?.status === 'DRAFT';
  const orderId = data?.displayId || data?.id || 'UAX-RECEIPT';
  const dateObj = useMemo(() => new Date(data?.timestamp || Date.now()), [data?.timestamp]);

  const pad2 = (n: number) => n.toString().padStart(2, '0');
  const dateStr = `${pad2(dateObj.getDate())}/${pad2(dateObj.getMonth() + 1)}/${dateObj.getFullYear()}`;
  const timeStr = `${pad2(dateObj.getHours())}:${pad2(dateObj.getMinutes())}`;

  if (!data) return null;

  const handlePrintRequest = async () => {
    setIsPrinting(true);
    try {
      const result = await HardwareService.printReceipt({
        ...data,
        displayId: orderId,
        branchName: resolvedBranchName,
        branchLocation: resolvedLocation,
      }, settings);
      if (result.success) {
        toast({ title: 'Print request sent', description: 'The receipt was sent to the configured printer.' });
        onPrint?.();
      } else {
        toast({ variant: 'destructive', title: 'Print failed', description: result.error || 'The printer could not complete the request.' });
      }
    } catch (error) {
      toast({ variant: 'destructive', title: 'Print failed', description: 'Could not connect to the configured printer.' });
    } finally {
      setIsPrinting(false);
    }
  };

  const handleBrowserPrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const handleDownloadTxt = () => {
    const content = generateReceiptTxt({
      ...data,
      displayId: orderId,
      branchName: resolvedBranchName,
      branchLocation: resolvedLocation,
    }, settings);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${orderId}.txt`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast({ title: 'Receipt downloaded', description: 'A text copy of this receipt has been saved.' });
  };

  const handleEditOrder = () => {
    const targetUnit = data.type?.toLowerCase();
    const routeMap: Record<string, string> = {
      lounge: '/lounge',
      store: '/store',
      carwash: '/carwash/pos',
    };
    router.push(routeMap[targetUnit] || '/dashboard');
    toast({ title: 'Opening station', description: `Loading the ${data.type || 'sales'} workspace.` });
  };

  // Branding and title resolution
  let brandHeader = settings?.storeHeader || SYSTEM_CONFIG.BUSINESS.NAME;
  if (brandHeader === 'URBAN ACCESSORIES') brandHeader = SYSTEM_CONFIG.BUSINESS.NAME;
  if (data.type === 'LOUNGE') brandHeader = settings?.loungeHeader || 'URBAN ADDRESS';
  else if (data.type === 'CARWASH') brandHeader = settings?.carwashHeader || 'URBAN AUTO EXPRESS';

  const money = (value: number) => (Number(value) || 0).toLocaleString('en-KE');
  const receiptWidth = paperWidth === 58 ? '220px' : '300px';
  const charWidth = paperWidth === 58 ? 32 : 42;

  const isCarwash = data.type === 'CARWASH';
  const isLounge = data.type === 'LOUNGE';
  const isReport = data.type === 'SYSTEM-REPORT' || Boolean(data.reportType);
  const isZReport = data.reportType === 'Z-REPORT';
  const isXReport = data.reportType === 'X-REPORT';
  const isLowStock = data.reportType === 'LOW-STOCK-REPORT';
  const isMovement = data.reportType === 'FAST-MOVING-REPORT' || data.reportType === 'SLOW-MOVING-REPORT';

  // Single source of truth for payment details
  const paybill = settings?.paybill && settings.paybill !== '516600' ? settings.paybill : PAYMENT_CONFIG.PAYBILL;
  const accountNo = accountNumberForBusiness(data.businessType || data.type);

  // Header tag line
  let topTag = isUnpaid ? '-- QUOTATION - NOT A RECEIPT --' : '-- PAID RECEIPT --';
  if (isZReport) topTag = '-- Z-REPORT (CLOSURE) --';
  else if (isXReport) topTag = '-- MID-SHIFT REPORT --';
  else if (isLowStock) topTag = '-- PROCUREMENT LIST --';
  else if (isMovement) topTag = '-- MOVEMENT AUDIT --';
  else if (isCarwash && isUnpaid) topTag = '-- SERVICE QUOTATION --';
  else if (isLounge && isUnpaid) topTag = '-- BILL QUOTATION --';

  // Title Banner
  let receiptTitle = isUnpaid ? 'BILL QUOTATION' : 'SALES RECEIPT';
  if (isZReport) receiptTitle = 'Z-REPORT (CLOSURE)';
  else if (isXReport) receiptTitle = 'X-REPORT (MID-SHIFT)';
  else if (isLowStock) receiptTitle = 'PROCUREMENT PICK-LIST';
  else if (isMovement) receiptTitle = data.displayTitle || 'MOVEMENT AUDIT';
  else if (data.reportType === 'CONSOLIDATED-PAYOUT') receiptTitle = 'TEAM PAYOUT LIST';
  else if (isCarwash) {
    receiptTitle = data.jobType === 'CARPET' ? 'CARPET SERVICE' : (isUnpaid ? 'SERVICE QUOTE' : 'SERVICE RECEIPT');
  }

  // Discount and subtotal logic: only show subtotal & discount if discount > 0
  const hasDiscount = Number(data.discount) > 0;
  const subtotalVal = data.subtotal !== undefined 
    ? Number(data.subtotal) 
    : (Number(data.total || 0) + Number(data.discount || 0));

  const items = Array.isArray(data.items) ? data.items : [];

  const EqualDivider = () => (
    <div className="w-full select-none overflow-hidden text-center text-[10px] font-mono leading-none tracking-[-1px] text-black whitespace-nowrap my-1">
      {'='.repeat(charWidth)}
    </div>
  );

  const DashDivider = () => (
    <div className="w-full select-none overflow-hidden text-center text-[10px] font-mono leading-none tracking-[-1px] text-black whitespace-nowrap my-1">
      {'-'.repeat(charWidth)}
    </div>
  );

  const ReceiptContent = () => (
    <div className="w-full bg-white text-black font-mono text-[10px] leading-[1.35] select-text py-2">
      {/* Top Tag */}
      <div className="text-center font-bold tracking-tight text-[11px] mb-1">
        {topTag}
      </div>

      {/* Business Details Header */}
      <div className="text-center space-y-0.5">
        <h4 className="font-bold text-[13px] uppercase leading-tight tracking-tight">
          {brandHeader}
        </h4>
        <p className="uppercase text-[10px]">{resolvedBranchName}</p>
        <p className="uppercase text-[10px]">{resolvedLocation}</p>
        {resolvedPhone && <p className="text-[10px]">TEL: {resolvedPhone}</p>}
        {settings?.vatNumber && <p className="text-[10px]">PIN: {settings.vatNumber}</p>}
        <p className="font-bold text-[10px] pt-0.5">
          PAYBILL: {paybill} ACC: {accountNo}
        </p>
      </div>

      {/* Title Banner */}
      <div className="my-1.5">
        <EqualDivider />
        <div className="text-center font-bold text-[11px] uppercase tracking-wider py-0.5">
          {receiptTitle}
        </div>
        <EqualDivider />
      </div>

      {/* Transaction Details */}
      <div className="space-y-0.5 text-[10px]">
        <div className="flex justify-between gap-1">
          <span className="shrink-0">REF ID :</span>
          <span className="font-bold truncate text-right">{orderId}</span>
        </div>
        <div className="flex justify-between gap-1">
          <span>DATE   :</span>
          <span>{dateStr}</span>
        </div>
        <div className="flex justify-between gap-1">
          <span>TIME   :</span>
          <span>{timeStr}</span>
        </div>
        {data.cashierName && (
          <div className="flex justify-between gap-1">
            <span className="shrink-0">CASHIER:</span>
            <span className="font-bold truncate uppercase text-right">{data.cashierName}</span>
          </div>
        )}
        {/* TABLE: only for restaurant/lounge orders; omit for carwash/store */}
        {isLounge && data.tableNumber && (
          <div className="flex justify-between gap-1">
            <span>TABLE  :</span>
            <span className="font-bold">{data.tableNumber}</span>
          </div>
        )}
        {isCarwash && data.attendantName && (
          <div className="flex justify-between gap-1">
            <span className="shrink-0">ATTENDANT:</span>
            <span className="font-bold truncate uppercase text-right">{data.attendantName}</span>
          </div>
        )}
        {isCarwash && data.jobType !== 'CARPET' && (data.vehicleMake || data.vehicleModel) && (
          <div className="flex justify-between gap-1">
            <span className="shrink-0">{String(data.vehicleMake || '').toUpperCase() === 'MOTORBIKE' ? 'VEHICLE TYPE:' : 'VEHICLE  :'}</span>
            <span className="truncate uppercase text-right">{[data.vehicleMake, data.vehicleModel].filter(Boolean).join(' ')}</span>
          </div>
        )}
        {isCarwash && data.plateNumber && (
          <div className="flex justify-between gap-1">
            <span>{data.jobType === 'CARPET' ? 'REFERENCE:' : 'REG NO   :'}</span>
            <span className="font-bold uppercase">{data.plateNumber}</span>
          </div>
        )}
        {isCarwash && data.jobType === 'CARPET' && data.carpetDimensions && (
          <div className="flex justify-between gap-1">
            <span>DIMENSIONS:</span>
            <span className="font-bold uppercase text-right">{data.carpetDimensions}</span>
          </div>
        )}
        {isCarwash && data.jobType !== 'CARPET' && data.vehicleColor && (
          <div className="flex justify-between gap-1">
            <span>COLOUR   :</span>
            <span className="uppercase">{data.vehicleColor}</span>
          </div>
        )}
        {data.customerName && (
          <div className="flex justify-between gap-1">
            <span className="shrink-0">CUSTOMER :</span>
            <span className="truncate uppercase text-right">{data.customerName}</span>
          </div>
        )}
        {data.customerPhone && (
          <div className="flex justify-between gap-1">
            <span>PHONE    :</span>
            <span>{data.customerPhone}</span>
          </div>
        )}
      </div>

      {/* Custom Sections */}
      {(settings?.receiptSections || []).filter(section => section.enabled && (section.title || section.content)).sort((a, b) => a.order - b.order).map(section => (
        <div key={section.id} className="pt-1">
          <DashDivider />
          {section.title && <p className="font-bold uppercase text-[9px]">{section.title}</p>}
          {section.content && <p className="whitespace-pre-wrap break-words text-[9px]">{section.content}</p>}
        </div>
      ))}

      {/* Items Section */}
      <div className="mt-1">
        <DashDivider />
        <div className={cn(
          "grid font-bold uppercase text-[10px] pb-0.5",
          paperWidth === 58 ? "grid-cols-[1fr_30px_65px] gap-1" : "grid-cols-[1fr_40px_80px] gap-1"
        )}>
          <span>DESCRIPTION</span>
          <span className="text-center">{isLowStock ? 'STOCK' : isMovement ? 'SOLD' : 'QTY'}</span>
          <span className="text-right">TOTAL</span>
        </div>
        <DashDivider />

        <div className="space-y-1 py-0.5">
          {items.map((item: any, idx: number) => {
            const qty = Number(item.quantity) || 1;
            const price = Number(item.price) || 0;
            const lineTotal = qty * price;
            return (
              <div
                key={item.id || item.productId || idx}
                className={cn(
                  "grid items-start text-[10px] leading-tight",
                  paperWidth === 58 ? "grid-cols-[1fr_30px_65px] gap-1" : "grid-cols-[1fr_40px_80px] gap-1"
                )}
              >
                <div className="min-w-0 break-words pr-1">
                  <span className="uppercase">{item.name || 'Item'}</span>
                  {item.notes && <div className="text-[9px] text-zinc-600">{item.notes}</div>}
                </div>
                <div className="text-center tabular-nums">{qty}</div>
                <div className="text-right tabular-nums">{money(lineTotal)}</div>
              </div>
            );
          })}
          {items.length === 0 && (
            <div className="py-2 text-center text-zinc-500">No items listed</div>
          )}
        </div>
      </div>

      {/* Totals Section */}
      <div className="mt-1">
        <DashDivider />
        <div className="space-y-0.5 text-[10px]">
          {/* Subtotal and Discount: ONLY displayed when a discount exists */}
          {hasDiscount && (
            <>
              <div className="flex justify-between">
                <span>SUBTOTAL</span>
                <span className="tabular-nums">KES {money(subtotalVal)}</span>
              </div>
              <div className="flex justify-between">
                <span>DISCOUNT</span>
                <span className="tabular-nums">- KES {money(data.discount)}</span>
              </div>
            </>
          )}

          {Number(data.tax) > 0 && (
            <div className="flex justify-between">
              <span>TAX</span>
              <span className="tabular-nums">KES {money(data.tax)}</span>
            </div>
          )}

          {Number(data.tip) > 0 && (
            <div className="flex justify-between">
              <span>TIP</span>
              <span className="tabular-nums">KES {money(data.tip)}</span>
            </div>
          )}

          <div className="flex justify-between text-[11px] font-bold pt-0.5">
            <span>{isUnpaid ? 'TOTAL DUE' : 'GRAND TOTAL'}</span>
            <span className="tabular-nums">KES {money(data.total)}</span>
          </div>

          {!isUnpaid && data.paymentMethod && (
            <div className="flex justify-between text-[10px] pt-0.5">
              <span>PAYMENT</span>
              <span className="font-medium uppercase">
                {data.paymentMethod}
                {data.paymentRef ? ` (${data.paymentRef})` : ''}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Footer Section */}
      <div className="mt-1">
        <DashDivider />
        <div className="text-center space-y-1 pt-1 text-[10px]">
          <p className="font-bold uppercase">
            STATUS: *** {isUnpaid ? 'QUOTATION - NOT A RECEIPT' : 'PAID'} ***
          </p>
          <p className="uppercase">{settings?.footerNote || 'THANK YOU FOR YOUR PATRONAGE'}</p>
          <p className="font-bold uppercase">{resolvedLegalEntity}</p>
          {settings?.footerTagline && (
            <p className="text-[9px] uppercase tracking-wider">{settings.footerTagline}</p>
          )}
        </div>
      </div>
    </div>
  );

  const Canvas = ({ expanded = false }: { expanded?: boolean }) => (
    <div className={cn(
      'receipt-canvas relative flex min-h-[440px] w-full items-start justify-center overflow-auto rounded-xl border border-zinc-200 p-4 sm:min-h-[540px] sm:p-8',
      expanded ? 'bg-zinc-100' : 'bg-[#f4f5f7]'
    )}>
      <div className="pointer-events-none absolute inset-0 opacity-[0.35]" style={{ backgroundImage: 'radial-gradient(#a1a1aa 0.7px, transparent 0.7px)', backgroundSize: '12px 12px' }} />
      <div className="relative flex min-h-full w-full justify-center">
        {/* Thermal till slip container: flat white paper, monospaced, sharp edges */}
        <div
          className="h-fit shrink-0 bg-white px-4 py-3 border border-zinc-300 sm:px-5"
          style={{ width: receiptWidth, transform: `scale(${zoom / 100})`, transformOrigin: 'top center' }}
        >
          <ReceiptContent />
          <div className="mt-3 border-t border-dashed border-zinc-400 pt-2 text-center text-[8px] font-mono tracking-widest text-zinc-400">
            --- END OF RECEIPT ---
          </div>
        </div>
      </div>
      <div className="absolute bottom-3 left-3 rounded-md border border-zinc-200 bg-white/90 px-2 py-1 text-[9px] font-mono font-semibold text-zinc-600 shadow-sm">
        {paperWidth}mm · {zoom}%
      </div>
    </div>
  );

  return (
    <div className={cn('flex w-full min-w-0 flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-white"><Ruler className="h-4 w-4" /></div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-zinc-900">Thermal Receipt Preview</p>
            <p className="text-[10px] text-zinc-500">POS-80 / POS-58 Character-Aligned Thermal Till Slip</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleBrowserPrint} className="h-9 gap-1.5 rounded-lg px-3 text-xs">
            <Share2 className="h-3.5 w-3.5" /> Browser Print
          </Button>
          <Button variant="outline" size="sm" onClick={() => setIsExpanded(true)} className="h-9 gap-1.5 rounded-lg px-3 text-xs">
            <Maximize2 className="h-3.5 w-3.5" /> Expand
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3">
        <div className="flex items-center gap-2">
          <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">Paper Width</span>
          <div className="inline-flex rounded-lg bg-zinc-100 p-1">
            {[58, 80].map((width) => (
              <button
                key={width}
                type="button"
                onClick={() => setPaperWidth(width as PaperWidth)}
                className={cn('h-8 rounded-md px-3 text-[10px] font-mono font-bold transition-colors', paperWidth === width ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-900')}
              >
                {width} mm
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-1 text-[9px] font-bold uppercase tracking-wider text-zinc-400">Zoom</span>
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(60, value - 10))} className="h-8 w-8"><ZoomOut className="h-4 w-4" /></Button>
          <span className="w-10 text-center text-xs font-mono font-bold tabular-nums">{zoom}%</span>
          <Button type="button" variant="ghost" size="icon" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(130, value + 10))} className="h-8 w-8"><ZoomIn className="h-4 w-4" /></Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Reset zoom" onClick={() => setZoom(100)} className="h-8 w-8"><RotateCcw className="h-3.5 w-3.5" /></Button>
        </div>
      </div>

      <Canvas />

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <Button onClick={handlePrintRequest} disabled={isPrinting} className={cn('h-12 rounded-lg text-xs font-bold font-mono', isUnpaid ? 'bg-amber-600 text-white hover:bg-amber-700' : 'bg-zinc-900 text-white hover:bg-zinc-800')}>
          {isPrinting ? <RefreshCcw className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
          {isUnpaid ? 'PRINT SERVICE QUOTE' : 'PRINT THERMAL RECEIPT'}
        </Button>
        <Button onClick={handleDownloadTxt} variant="outline" className="h-12 rounded-lg text-xs font-semibold font-mono">
          <FileText className="mr-2 h-4 w-4" /> EXPORT POS TXT
        </Button>
        <Button onClick={handleEditOrder} variant="outline" className="h-11 rounded-lg text-xs font-semibold sm:col-span-2">
          <Edit2 className="mr-2 h-4 w-4" /> Open Station to Edit Order
        </Button>
      </div>
      {onClose && <Button onClick={onClose} variant="ghost" className="h-10 text-xs text-zinc-500">Close preview</Button>}

      {/* Expanded Modal */}
      <Dialog open={isExpanded} onOpenChange={setIsExpanded}>
        <DialogContent className="flex max-h-[94dvh] w-[calc(100vw-1rem)] max-w-4xl flex-col gap-3 overflow-y-auto rounded-xl border border-zinc-200 bg-white p-3 sm:p-5">
          <div className="flex items-center justify-between pr-8">
            <div>
              <DialogTitle className="text-base font-bold font-mono">Thermal Till Slip Preview</DialogTitle>
              <DialogDescription className="text-xs font-mono">Character-aligned 58mm / 80mm thermal receipt inspection.</DialogDescription>
            </div>
            <Button variant="outline" size="icon" onClick={() => setIsExpanded(false)} aria-label="Close expanded canvas"><X className="h-4 w-4" /></Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-50 p-2">
            <div className="flex items-center gap-1">
              {[58, 80].map((width) => (
                <Button key={width} type="button" size="sm" variant={paperWidth === width ? 'default' : 'outline'} onClick={() => setPaperWidth(width as PaperWidth)} className="font-mono text-xs">
                  {width} mm
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="icon" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(60, value - 10))}><ZoomOut className="h-4 w-4" /></Button>
              <span className="w-12 text-center text-xs font-mono font-bold">{zoom}%</span>
              <Button type="button" variant="outline" size="icon" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(130, value + 10))}><ZoomIn className="h-4 w-4" /></Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Reset zoom" onClick={() => setZoom(100)}><RotateCcw className="h-4 w-4" /></Button>
            </div>
          </div>
          <Canvas expanded />
          <div className="flex flex-wrap gap-2">
            <Button onClick={handlePrintRequest} disabled={isPrinting} className="flex-1 font-mono text-xs">
              <Printer className="mr-2 h-4 w-4" />{isPrinting ? 'Sending…' : 'Print Thermal'}
            </Button>
            <Button onClick={handleDownloadTxt} variant="outline" className="flex-1 font-mono text-xs">
              <FileText className="mr-2 h-4 w-4" />Save TXT
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Hidden print root for browser printing via @media print */}
      <div id="print-root" className="hidden printable-receipt">
        <ReceiptContent />
      </div>
    </div>
  );
}
