import { describe, expect, it } from 'vitest';
import { planCarpetClassification } from '../../scripts/migrate-carwash-service-types.mjs';
import {
  canSwitchCarwashMode,
  filterCarwashServicesByType,
  isCarpetServiceCandidate,
  resolveCarwashServiceType,
} from './carwash-service-type';

describe('carwash vehicle and carpet service types', () => {
  it('defaults historical rows with no type to vehicle', () => {
    expect(resolveCarwashServiceType(undefined)).toBe('vehicle');
    expect(filterCarwashServicesByType([{ id: 'old' }, { id: 'rug', serviceType: 'carpet' }], 'vehicle'))
      .toEqual([{ id: 'old' }]);
  });

  it('keeps each mode limited to its explicit type', () => {
    const services = [
      { name: 'Exterior Wash', serviceType: 'vehicle' },
      { name: 'Carpet 2x6', serviceType: 'carpet' },
    ];
    expect(filterCarwashServicesByType(services, 'vehicle').map((service) => service.name)).toEqual(['Exterior Wash']);
    expect(filterCarwashServicesByType(services, 'carpet').map((service) => service.name)).toEqual(['Carpet 2x6']);
  });

  it('identifies review candidates without matching unrelated words', () => {
    expect(isCarpetServiceCandidate({ name: 'Carpet 3x5', category: 'Wash' })).toBe(true);
    expect(isCarpetServiceCandidate({ name: 'Door Mat', category: 'Special' })).toBe(true);
    expect(isCarpetServiceCandidate({ name: 'Automatic Wash', category: 'Wash' })).toBe(false);
  });

  it('blocks a mode switch while the cart has lines', () => {
    expect(canSwitchCarwashMode('vehicle', 'carpet', ['vehicle'])).toBe(false);
    expect(canSwitchCarwashMode('vehicle', 'carpet', [])).toBe(true);
    expect(canSwitchCarwashMode('carpet', 'carpet', ['carpet'])).toBe(true);
  });

  it('plans candidate classification as a dry run and is idempotent after application', () => {
    const rows = [
      { id: 'candidate', name: 'Carpet Cleaning', service_type: 'vehicle' },
      { id: 'already-carpet', name: 'Area Rug Wash', service_type: 'carpet' },
      { id: 'vehicle', name: 'Automatic Wash', service_type: 'vehicle' },
    ];
    const dryRun = planCarpetClassification(rows);
    expect(dryRun.candidates.map((row) => row.id)).toEqual(['candidate', 'already-carpet']);
    expect(dryRun.changes.map((row) => row.id)).toEqual(['candidate']);
    expect(rows[0].service_type).toBe('vehicle');

    rows[0].service_type = 'carpet';
    expect(planCarpetClassification(rows).changes).toEqual([]);
  });
});
