export const CARWASH_SERVICE_TYPES = ['vehicle', 'carpet'] as const;

export type CarwashServiceType = (typeof CARWASH_SERVICE_TYPES)[number];

/** Historical rows without a type stay in the vehicle workflow until reviewed. */
export function resolveCarwashServiceType(value: unknown): CarwashServiceType {
  return value === 'carpet' ? 'carpet' : 'vehicle';
}

export function isCarwashServiceType(value: unknown): value is CarwashServiceType {
  return CARWASH_SERVICE_TYPES.includes(value as CarwashServiceType);
}

export function filterCarwashServicesByType<T extends { serviceType?: unknown; service_type?: unknown }>(
  services: T[],
  serviceType: CarwashServiceType
): T[] {
  return services.filter((service) =>
    resolveCarwashServiceType(service.serviceType ?? service.service_type) === serviceType
  );
}

export function isCarpetServiceCandidate(service: { name?: unknown; category?: unknown }): boolean {
  const searchableText = `${String(service.name ?? '')} ${String(service.category ?? '')}`;
  return /carpet|rug|mats?\b/i.test(searchableText);
}

export function canSwitchCarwashMode(
  currentMode: CarwashServiceType,
  nextMode: CarwashServiceType,
  cartItemTypes: Array<CarwashServiceType | undefined>
): boolean {
  return currentMode === nextMode || cartItemTypes.length === 0;
}
