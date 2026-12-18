import { NextResponse } from 'next/server';
import { CAR_WASH_CATEGORIES, CAR_WASH_SERVICES, CarWashCategory, CarWashService } from '@/data/carWashServices';
import { mapRowToCarWashService } from '@/lib/carwash-services';
import { resolveCarwashServiceType } from '@/lib/carwash-service-type';
import { getSupabaseAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const carpetFallback = (
  id: string,
  name: string,
  category: CarWashCategory,
  price: number
): CarWashService => ({
  id,
  name,
  serviceType: 'carpet',
  category,
  pricingType: 'fixed',
  price,
  currency: 'KES',
  isActive: true,
  sortOrder: 1001,
  commission: 30,
});

const CARPET_FALLBACK_SERVICES: CarWashService[] = [
  carpetFallback('pdf-PP9PM6JMQrFUKtLNKPBu', 'CARPET', 'Special', 400),
  carpetFallback('pdf-PLcVNjUjSPST6VrmAhXL', 'CARPET', 'Special', 500),
  carpetFallback('pdf-mL3gyX9VZyeUeozj1Rgg', 'CARPET', 'Carpets and Rugs', 600),
  carpetFallback('pdf-dDm46UOays8RMiV5hWTl', 'CARPET', 'Carpets and Rugs', 700),
  carpetFallback('pdf-DFDkiQN99YGY0m1HzmVA', 'CARPET', 'Carpets and Rugs', 800),
  carpetFallback('pdf-3PDbJm7H3nBycDg8aWzF', 'CARPET', 'Carpets and Rugs', 900),
  carpetFallback('pdf-UgUeSQx5enpVSe2ah8Cr', 'CARPET', 'Special', 1000),
  carpetFallback('pdf-zk3ES7vObCaMHepkTMjJ', 'CARPET', 'Carpets and Rugs', 1100),
  carpetFallback('pdf-sUmNqYznB2QFQAcEdYkB', 'CARPET', 'Carpets and Rugs', 1200),
  carpetFallback('pdf-pf6jLVzcTQlJIZdZuIq1', 'CARPET', 'Carpets and Rugs', 1400),
  carpetFallback('pdf-HHzd9iNtpcKWNseAm6qU', 'CARPET', 'Carpets and Rugs', 1500),
  carpetFallback('pdf-ASm4yGYZ74T6rCgINfzc', 'CARPET 2*6', 'Carpets and Rugs', 400),
  carpetFallback('pdf-nah9RvUIQMurczzEzKPr', 'CARPET 3*5', 'Wash', 500),
  carpetFallback('pdf-LA3Ppyex1D4OYNtNqJjj', 'CARPET 4*6', 'Wash', 600),
  carpetFallback('pdf-8soVfUTaSXBQwsvMlqLp', 'CARPET 5*8', 'Wash', 700),
  carpetFallback('pdf-vTDlkniJoyEElxoZkHZu', 'CARPET 6*9', 'Wash', 1000),
  carpetFallback('pdf-ClG3aivIIntV01HBQOBa', 'CARPET 7*10', 'Wash', 1000),
  carpetFallback('pdf-hXMqJegIpxVOSzi6182Q', 'CARPET 8*10', 'Wash', 1200),
  carpetFallback('pdf-1oiWN21VUstuqTAlZ2zg', 'CARPET 9*12', 'Wash', 1300),
];

const MOTORBIKE_FALLBACK_SERVICE: CarWashService = {
  id: 'pdf-t0gWmoNV7tqhOyrfW8Vm',
  name: 'MOTORBIKE',
  serviceType: 'vehicle',
  category: 'Wash',
  pricingType: 'fixed',
  price: 100,
  currency: 'KES',
  isActive: true,
  sortOrder: 1002,
  commission: 30,
};


const STEAM_WASH_FALLBACK_SERVICES: CarWashService[] = [
  {
    id: 'pdf-dLwDGxCKlenB8PI5FmGa',
    name: 'Engine Wash Steam',
    serviceType: 'vehicle',
    category: 'Detailing',
    pricingType: 'fixed',
    price: 1000,
    currency: 'KES',
    isActive: true,
    sortOrder: 1001,
    commission: 30,
  },
  {
    id: 'pdf-ipwaPy4JWC8D2vuIJAnp',
    name: 'steam wash',
    serviceType: 'vehicle',
    category: 'Detailing',
    pricingType: 'fixed',
    price: 1200,
    currency: 'KES',
    isActive: true,
    sortOrder: 1002,
    commission: 30,
  },
  {
    id: 'pdf-EEVYXbZvgPNVtpiBuZzL',
    name: 'steam wash',
    serviceType: 'vehicle',
    category: 'Detailing',
    pricingType: 'fixed',
    price: 1300,
    currency: 'KES',
    isActive: true,
    sortOrder: 1002,
    commission: 30,
  },
  {
    id: 'pdf-zqnjMvYfN2PicftlOT0x',
    name: 'steam wash',
    serviceType: 'vehicle',
    category: 'Detailing',
    pricingType: 'fixed',
    price: 1500,
    currency: 'KES',
    isActive: true,
    sortOrder: 1002,
    commission: 30,
  },
  {
    id: 'pdf-hW43EDGwb4SLpjmecSwj',
    name: 'STEAM WASH',
    serviceType: 'vehicle',
    category: 'Detailing',
    pricingType: 'fixed',
    price: 2000,
    currency: 'KES',
    isActive: true,
    sortOrder: 1002,
    commission: 30,
  },
];

function getFallbackServices(): CarWashService[] {
  return [
    ...CAR_WASH_SERVICES.filter((service) => service.isActive).map((service) => ({
      ...service,
      serviceType: resolveCarwashServiceType(service.serviceType),
    })),
    ...STEAM_WASH_FALLBACK_SERVICES,
    ...CARPET_FALLBACK_SERVICES,
    MOTORBIKE_FALLBACK_SERVICE,
  ];
}

export async function GET() {
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from('carwash_services')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true });

    if (error) {
      return NextResponse.json(
        {
          services: getFallbackServices(),
          categories: CAR_WASH_CATEGORIES,
          source: 'fallback',
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const rows = Array.isArray(data) ? data : [];
    const services = rows.length > 0
      ? rows.map(mapRowToCarWashService)
      : getFallbackServices();

    return NextResponse.json(
      {
        services,
        categories: CAR_WASH_CATEGORIES,
        source: rows.length > 0 ? 'db' : 'fallback',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      {
        services: getFallbackServices(),
        categories: CAR_WASH_CATEGORIES,
        source: 'fallback',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
