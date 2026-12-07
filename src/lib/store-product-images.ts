import { STORE_PRODUCT_IMAGE_FILES } from '@/data/store-product-image-files';

type StoreImageProduct = {
  unit?: unknown;
  name?: unknown;
  original_name?: unknown;
  image?: unknown;
  imageUrl?: unknown;
  image_url?: unknown;
};

function normalizeStoreProductName(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.(?:jpe?g|jfif|png|webp|avif|svg)$/i, '')
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]/g, '');
}

const imageByName = new Map(
  STORE_PRODUCT_IMAGE_FILES.map(({ sourceName, publicFile }) => [
    normalizeStoreProductName(sourceName),
    publicFile,
  ])
);

// Explicit links cover source filenames with reviewed inventory spelling variants.
const inventoryNameToImageFile: Record<string, string> = {
  carplantrimandbumper: 'car plan trim and bumber shine 500ml.jpg',
  carplantrimandbumpershine: 'car plan trim and bumber shine 500ml.jpg',
  carplantrimandbumpershine500ml: 'car plan trim and bumber shine 500ml.jpg',
  crystalcoatingswordpro250ml: 'crystall coating sword pro 250ml.jpg',
  dasani1litre: 'dasani 1 litre.jfif',
  dasaniilitre: 'dasani 1 litre.jfif',
  dahboardpolishgladiator295ml: 'dashboard polish gladiator 295ml.jfif',
  dashboardpoilshpowereagle500ml: 'dashboard polish power eagle 500ml.jpg',
  datacablesjx47cc: 'data cable six47cc.jfif',
  flamingocarwashshampoo: 'flamimgo car wash shampoo.jpg',
  hieldsheen300ml: 'hield sheen 300ml.png',
  shieldsheen300ml: 'hield sheen 300ml.png',
  drmarcusairfreshener: 'air freshner dr marcus.jpg',
};

function publicAssetPath(file: string): string {
  return `/assets/store-products/${file.split('/').map(encodeURIComponent).join('/')}`;
}

/** Return a stored image first, then the reviewed Store Images match. */
export function getStoreProductImage(product: StoreImageProduct): string | undefined {
  if (String(product.unit ?? '').toUpperCase() !== 'STORE') return undefined;

  const existing = [product.imageUrl, product.image_url, product.image].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  if (existing) return existing.trim();

  for (const candidate of [product.name, product.original_name]) {
    const key = normalizeStoreProductName(candidate);
    const alias = inventoryNameToImageFile[key];
    const file = (alias && imageByName.get(normalizeStoreProductName(alias))) || imageByName.get(key);
    if (file) return publicAssetPath(file);
  }

  return undefined;
}
