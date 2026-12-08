import type { BusinessUnit, OrderItem, Product, ProductDepartment } from '@/lib/types';

export type StoreProductDepartment = 'STORE' | 'AUTO_ACCESSORIES';

/**
 * Resolves and validates the authoritative ProductDepartment for a POS catalog product.
 * Returns null if the product belongs to another business unit or department.
 */
export function resolvePosProductDepartment(
  product: Pick<Product, 'unit' | 'department'>,
  stationUnit: BusinessUnit,
  activeStoreDepartment: StoreProductDepartment = 'STORE'
): ProductDepartment | null {
  if (product.unit && product.unit !== stationUnit) {
    return null;
  }

  if (stationUnit === 'LOUNGE') {
    const resolved = product.department ?? 'LOUNGE';
    return resolved === 'LOUNGE' ? 'LOUNGE' : null;
  }

  if (stationUnit === 'CARWASH') {
    const resolved = product.department ?? 'CARWASH';
    return resolved === 'CARWASH' ? 'CARWASH' : null;
  }

  // STORE station separates STORE and AUTO_ACCESSORIES departments
  const resolved = product.department ?? 'STORE';
  return resolved === activeStoreDepartment ? activeStoreDepartment : null;
}

/**
 * Ensures every cart item carries an explicit product department.
 * Preserves existing valid item department if present; otherwise stamps the station department.
 */
export function normalizeCartItemsDepartment(
  items: OrderItem[] | null | undefined,
  department: ProductDepartment
): OrderItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    ...item,
    department: (item.department ?? department) as ProductDepartment,
  }));
}

/**
 * Normalizes cart items for Hold Order / Finalize Sale / M-Pesa persistence:
 * every item is marked COMMITTED and stamped with the authoritative department.
 */
export function commitCartItemsWithDepartment(
  items: OrderItem[] | null | undefined,
  department: ProductDepartment
): OrderItem[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    ...item,
    department,
    status: 'COMMITTED' as const,
  }));
}
