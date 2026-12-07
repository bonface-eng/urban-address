import { LOUNGE_PRODUCT_IMAGE_FILES } from '@/data/lounge-product-image-files';

type LoungeImageProduct = {
  unit?: unknown;
  name?: unknown;
  original_name?: unknown;
  image?: unknown;
  imageUrl?: unknown;
  image_url?: unknown;
};

export function normalizeLoungeProductName(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.[^.]+$/, '')
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]/g, '');
}

const imageByName = new Map(
  LOUNGE_PRODUCT_IMAGE_FILES.map((file) => [normalizeLoungeProductName(file), file])
);

// A few supplied filenames use spelling and size formats that differ from the
// existing inventory names. Keep those links explicit so images are never
// assigned to a merely similar product.
const inventoryNameToImageFile: Record<string, string> = {
  amarula1ltr: 'Amarula 1litr.jpg',
  asconired750ml: 'Asconu Red 750ml.webp',
  ballantines1litre: 'Ballantines 1ltr.jpg',
  beef1kgdrywet: 'Beef 1kg dry or wet.jfif',
  beef12drywet: 'Beef half kg Dry or Wet.jfif',
  beef14drywet: 'Beef quarter kg dry or wet.jfif',
  beef34drywet: 'Beef three quaters dry or wet.jfif',
  bond7350ml: 'Bond 7 359ml.jpg',
  caminogoldtot: 'Camini gold Tot.png',
  chickenbroiler12: 'Chicken broiler half.jfif',
  chickenbroiler14: 'Chicken broiler quarter.jfif',
  chickenbroiler34: 'Chicken broiler three quater.jfif',
  chickenkienyeji12: 'Chicken kienyeji half.jfif',
  chickenkienyeji14: 'Chicken kienyeji quarter.jfif',
  chickenkienyeji34: 'Chicken kienyeji three quarter.jfif',
  coffeeblack: 'Coffe black.jfif',
  glenfiddich12yrs: "glen fiddich 12yys.jpg",
  gordonsdrygin1litre: 'gordon dry gin 1 ltr.jfif',
  gordonsdrygn350ml: 'gordon dry gn 350ml.jfif',
  gordonsdrygin350ml: 'gordon dry gn 350ml.jfif',
  gordonsdrygin750ml: 'gordons dry gin 750ml.jfif',
  gordonspink: 'gordond pink.jfif',
  gordonspink750ml: 'gordond pink 750ml.jfif',
  hennessey1litre: 'hennessey 1 Litr.jfif',
  hennesseyvs1ltr: 'hennessey vs 1 litr.jfif',
  jackdaniels1l: 'J.D 1 litre.jfif',
  jackdaniels375ml: 'J.D 375 ml.jfif',
  johnniewalkerred375ml: 'J.W Red 350ml.jfif',
  jwblack750ml: 'J.W Black 375ml.jfif',
};

function publicAssetPath(file: string): string {
  const browserFile = file.replace(/\.jfif$/i, '.jpg');
  return `/assets/lounge-products/${browserFile.split('/').map(encodeURIComponent).join('/')}`;
}

/** Return an explicitly stored image first, then the matching supplied lounge image. */
export function getLoungeProductImage(product: LoungeImageProduct): string | undefined {
  if (String(product.unit ?? '').toUpperCase() !== 'LOUNGE') return undefined;

  const existing = [product.imageUrl, product.image_url, product.image].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );
  if (existing) return existing.trim();

  for (const candidate of [product.name, product.original_name]) {
    const key = normalizeLoungeProductName(candidate);
    const file = inventoryNameToImageFile[key] ? inventoryNameToImageFile[key] : imageByName.get(key);
    if (file) return publicAssetPath(file);
  }

  return undefined;
}
