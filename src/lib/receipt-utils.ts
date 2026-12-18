import { accountNumberForBusiness, BUSINESS_CONTACT, PAYMENT_CONFIG, SYSTEM_CONFIG } from '@/lib/config';

/**
 * generateReceiptTxt
 * Master logic for generating character-aligned TXT receipts for 42-column POS80 printers.
 * Handles Sales, Reports, Vouchers, and Unpaid Quotes.
 */
export function generateReceiptTxt(data: any, settings?: any): string {
  const cols = 42;
  const separator = "-".repeat(cols);
  const doubleSeparator = "=".repeat(cols);
  
  const isReport = data.type === 'SYSTEM-REPORT' || data.reportType;
  const isVoucher = data.type === 'COMMISSION-VOUCHER';
  const isExpense = data.type === 'PETTY_CASH';
  const isCarwash = data.type === 'CARWASH';
  const isCarpet = data.jobType === 'CARPET';
  const isConsolidated = data.reportType === 'CONSOLIDATED-BILL';
  const isUnpaid = data.status === 'PENDING' || !data.status || data.status === 'DRAFT';
  const isLowStockReport = data.reportType === 'LOW-STOCK-REPORT';
  const isMovementReport = data.reportType === 'FAST-MOVING-REPORT' || data.reportType === 'SLOW-MOVING-REPORT';

  let brandHeader = settings?.storeHeader || SYSTEM_CONFIG.BUSINESS.NAME;
  if (brandHeader === 'URBAN ACCESSORIES') brandHeader = SYSTEM_CONFIG.BUSINESS.NAME;
  if (data.type === 'LOUNGE') {
    brandHeader = settings?.loungeHeader || 'URBAN ADDRESS';
  } else if (data.type === 'CARWASH') {
    brandHeader = settings?.carwashHeader || 'URBAN AUTO EXPRESS';
  }

  // Single source of truth for payment details
  const paybill = settings?.paybill && settings.paybill !== '516600' ? settings.paybill : PAYMENT_CONFIG.PAYBILL;
  const accountNo = accountNumberForBusiness(data.businessType || data.type);

  const branchName = data.branchName || settings?.branchName || 'NAKA CENTER BRANCH';
  const location = data.branchLocation || settings?.location || 'NAKURU, KENYA';
  const tel = BUSINESS_CONTACT.PHONE;
  const dateObj = new Date(data.timestamp || Date.now());
  const orderId = data.displayId || data.id || `UAX-${Math.random().toString(36).substring(7).toUpperCase()}`;

  const pad2 = (n: number) => n.toString().padStart(2, '0');
  const dateStr = `${pad2(dateObj.getDate())}/${pad2(dateObj.getMonth() + 1)}/${dateObj.getFullYear()}`;
  const timeStr = `${pad2(dateObj.getHours())}:${pad2(dateObj.getMinutes())}`;

  let content = "";
  
  // Status Header Tag
  const topTag = isReport 
    ? (data.reportType === 'Z-REPORT' ? "-- Z-REPORT (CLOSURE) --" : isLowStockReport ? "-- PROCUREMENT LIST --" : "-- AUDIT REPORT --")
    : (isUnpaid ? "-- QUOTATION - NOT A RECEIPT --" : "-- PAID RECEIPT --");
  content += `${topTag}`.padStart((cols + topTag.length) / 2) + "\n\n";

  content += `${brandHeader.padStart((cols + brandHeader.length) / 2)}\n`;
  content += `${branchName.padStart((cols + branchName.length) / 2)}\n`;
  content += `${location.padStart((cols + location.length) / 2)}\n`;
  content += `TEL: ${tel}`.padStart((cols + 5 + tel.length) / 2) + "\n";
  if (settings?.vatNumber) {
    content += `PIN: ${settings.vatNumber}`.padStart((cols + 5 + settings.vatNumber.length) / 2) + "\n";
  }
  content += `PAYBILL: ${paybill} ACC: ${accountNo}`.padStart((cols + 17 + paybill.length + accountNo.length) / 2) + "\n\n";
  
  content += doubleSeparator + "\n";
  
  let title = isUnpaid ? "BILL QUOTATION" : "SALES RECEIPT";
  if (data.reportType === 'X-REPORT') title = "X-REPORT (MID-SHIFT)";
  else if (data.reportType === 'Z-REPORT') title = "Z-REPORT (CLOSURE)";
  else if (isLowStockReport) title = "PROCUREMENT PICK-LIST";
  else if (data.reportType === 'CONSOLIDATED-PAYOUT') title = "TEAM PAYOUT LIST";
  else if (data.reportType === 'INVENTORY-REPORT') title = data.displayTitle || "INVENTORY AUDIT";
  else if (isMovementReport) title = data.displayTitle || "MOVEMENT AUDIT";
  else if (isConsolidated) title = "CONSOLIDATED RECEIPT";
  else if (isVoucher) title = "COMMISSION VOUCHER";
  else if (isExpense) title = "EXPENSE VOUCHER";
  else if (isCarwash) title = isCarpet ? "CARPET SERVICE" : (isUnpaid ? "SERVICE QUOTE" : "SERVICE RECEIPT");
  
  content += title.padStart((cols + title.length) / 2) + "\n";
  content += doubleSeparator + "\n\n";
  
  content += `REF ID : ${orderId}\n`;
  content += `DATE   : ${dateStr}\n`;
  content += `TIME   : ${timeStr}\n`;
  
  if (data.cashierName) content += `CASHIER: ${data.cashierName.toUpperCase()}\n`;
  if (isCarwash) content += `ATTENDANT: ${(data.attendantName || 'UNASSIGNED').toUpperCase()}\n`;
  if (data.customerName) content += `CUSTOMER: ${data.customerName.toUpperCase()}\n`;
  if (data.customerPhone) content += `PHONE: ${data.customerPhone}\n`;
  if (isCarwash && !isCarpet && (data.vehicleMake || data.vehicleModel)) {
    const isMotorbike = String(data.vehicleMake || '').toUpperCase() === 'MOTORBIKE';
    content += `${isMotorbike ? 'VEHICLE TYPE' : 'VEHICLE'}: ${[data.vehicleMake, data.vehicleModel].filter(Boolean).join(' ').toUpperCase()}\n`;
  }
  if (data.vehicleColor && isCarwash && !isCarpet) content += `COLOUR: ${String(data.vehicleColor).toUpperCase()}\n`;
  if (data.tableNumber) content += `TABLE  : ${data.tableNumber}\n`;
  if (data.plateNumber) content += `${isCarpet ? 'REF' : 'VEHICLE'}: ${data.plateNumber}\n`;
  if (data.carpetDimensions && isCarpet) content += `SIZE   : ${data.carpetDimensions}\n`;
  
  content += "\n" + separator + "\n";

  (settings?.receiptSections || []).filter((section: any) => section.enabled && (section.title || section.content)).sort((a: any, b: any) => a.order - b.order).forEach((section: any) => {
    if (section.title) content += `${String(section.title).toUpperCase()}\n`;
    if (section.content) content += `${section.content}\n`;
    content += separator + "\n";
  });
  
  if (isLowStockReport || data.reportType === 'INVENTORY-REPORT') {
    content += "DESCRIPTION".padEnd(25) + "QTY".padStart(17) + "\n";
  } else if (isMovementReport) {
    content += "DESCRIPTION".padEnd(25) + "SOLD".padStart(17) + "\n";
  } else if (data.reportType === 'CONSOLIDATED-PAYOUT') {
    content += "TEAM MEMBER".padEnd(25) + "TOTAL KES".padStart(17) + "\n";
  } else {
    content += "DESCRIPTION".padEnd(20) + "QTY".padEnd(6) + "TOTAL".padStart(16) + "\n";
  }
  
  content += separator + "\n";
  
  data.items?.forEach((item: any) => {
    if (isLowStockReport || data.reportType === 'INVENTORY-REPORT') {
      const name = (item.name || 'Item').substring(0, 24).padEnd(25);
      const stock = (item.quantity || 0).toString().padStart(17);
      content += `${name}${stock}\n`;
    } else if (isMovementReport) {
      const name = (item.name || 'Item').substring(0, 24).padEnd(25);
      const sold = (item.quantity || 0).toString().padStart(17);
      content += `${name}${sold}\n`;
    } else if (data.reportType === 'CONSOLIDATED-PAYOUT') {
      const name = (item.name || 'Item').substring(0, 24).padEnd(25);
      const total = (Number(item.price) || 0).toLocaleString().padStart(17);
      content += `${name}${total}\n`;
    } else {
      const name = (item.name || 'Item').substring(0, 19).padEnd(20);
      const qty = (item.quantity || 1).toString().padEnd(6);
      const price = ((Number(item.price) || 0) * (Number(item.quantity) || 1)).toLocaleString().padStart(16);
      content += `${name}${qty}${price}\n`;
    }
  });
  
  content += separator + "\n";
  if (!isReport) {
    // Show discount and subtotal lines ONLY when a discount exists
    if (Number(data.discount) > 0) {
      const subtotalVal = data.subtotal !== undefined ? Number(data.subtotal) : (Number(data.total || 0) + Number(data.discount));
      content += "SUBTOTAL".padEnd(26) + `KES ${subtotalVal.toLocaleString()}`.padStart(16) + "\n";
      content += "DISCOUNT".padEnd(26) + `-KES ${Number(data.discount).toLocaleString()}`.padStart(16) + "\n";
    }
    if (Number(data.tax) > 0) content += "TAX".padEnd(26) + `KES ${Number(data.tax).toLocaleString()}`.padStart(16) + "\n";
    if (Number(data.tip) > 0) content += "TIP".padEnd(26) + `KES ${Number(data.tip).toLocaleString()}`.padStart(16) + "\n";
    content += "GRAND TOTAL".padEnd(20) + " ".padEnd(6) + `KES ${Number(data.total || 0).toLocaleString()}`.padStart(16) + "\n";

    if (!isUnpaid && data.paymentMethod) {
      const payStr = data.paymentRef ? `${data.paymentMethod} (REF: ${data.paymentRef})` : String(data.paymentMethod);
      content += `PAYMENT: ${payStr.toUpperCase()}\n`;
    }
  } else {
    content += "TOTAL VOLUME".padEnd(20) + " ".padEnd(6) + `KES ${Number(data.total || 0).toLocaleString()}`.padStart(16) + "\n";
  }
  content += separator + "\n\n";

  if (isUnpaid) {
    content += "STATUS: *** QUOTATION - NOT A RECEIPT ***\n";
    content += "THIS IS NOT A FISCAL RECEIPT\n";
    content += `${settings?.unpaidFooterMessage || 'PLEASE SETTLE AT THE COUNTER'}\n\n`;
  } else {
    content += "STATUS: *** PAID ***\n";
    content += `${(settings?.footerNote || 'THANK YOU FOR YOUR PATRONAGE').toUpperCase()}\n\n`;
  }

  const legalEntity = settings?.legalEntityName || SYSTEM_CONFIG.BUSINESS.LEGAL_NAME || 'URBAN AUTO EXPRESS LTD';
  content += `${legalEntity.toUpperCase()}\n`;

  return content;
}
