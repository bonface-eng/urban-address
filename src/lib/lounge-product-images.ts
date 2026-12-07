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
    .replace(/\.(?:jpe?g|jfif|png|webp|avif|svg)$/i, '')
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]/g, '');
}

const imageByName = new Map(
  LOUNGE_PRODUCT_IMAGE_FILES.map(({ sourceName, publicFile }) => [
    normalizeLoungeProductName(sourceName),
    publicFile,
  ])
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
  mutton1kgdrywet: 'mutton 1kg dry or wet.jfif',
  mutton12drywet: 'mutton half dry or wet.jfif',
  mutton14drywet: 'mutton quarter dry or wet.jfif',
  mutton34drywet: 'mutton three quarter dry or wet.jfif',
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
  guinessbtl: 'Guinness.jpg',
  gordonsdrygin1litre: 'gordon dry gin 1 ltr.jfif',
  gordonsdrygn350ml: 'gordon dry gn 350ml.jfif',
  gordonsdrygin350ml: 'gordon dry gn 350ml.jfif',
  gordonsdrygin750ml: 'gordons dry gin 750ml.jfif',
  gordonspink: 'gordond pink.jfif',
  gordonspink750ml: 'gordond pink 750ml.jfif',
  hennessey1litre: 'hennessey 1 Litr.jfif',
  hennessy1litre: 'hennessey 1 Litr.jfif',
  hennesseyvs1ltr: 'hennessey vs 1 litr.jfif',
  jackdaniels1l: 'J.D 1 litre.jfif',
  jackdaniels375ml: 'J.D 375 ml.jfif',
  guaranacan: 'smirnoff guarana 330ml.jfif',
  hennessyspecialeditionlebro: 'hennessy special edition LeBron 700ml.jpg',
  hennessyvsop750ml: 'Hennessy vsop 700ml.jfif',
  jimbeamhoney1ltr: 'Jim beam honey 1litre.png',
  jaggmister1l: 'Jagermeister 1 litre.jfif',
  keringet1l: 'Keringet 1 Litre.webp',
  kizombabeef12kg: 'Kizomba beef half kg.jfif',
  kizombabeef14kg: 'Kizomba beef quarter kg.jfif',
  kizombabeef14: 'Kizomba beef quarter kg.jfif',
  kizombabeef1kg: 'Kizomba beef 1kg.jfif',
  kizomba12mutton: 'Kizomba half mutton.jfif',
  kizombahalfmutton: 'Kizomba half mutton.jfif',
  manyattacan330ml: 'Manyatta can 33oml.jfif',
  martellvs1litre: 'Martell V.S 1 Litre.jfif',
  martellvs750ml: 'Martell V.S 750ml.jfif',
  martellvsop750ml: 'Martell V.S.O.P 750ML.jfif',
  martellvsop1litre: 'Martell V.sop 1 litre.jfif',
  muchomas750ml: 'mucho mass 750ml.png',
  muchomasred700ml: 'mucho mass red 750ml.jfif',
  muchomassp750ml: 'mucho mass SP 750 ml.jfif',
  pallmolcigaretespacket: 'pallmall cigaretes packet.jfif',
  smirnoffpineapplepunchcan3: 'smirnoff pineapple punch can 330ml.jfif',
  smirnofficeraspberrybottle: 'smirnoff raspberry bottle.jfif',
  tumbukiza12kg: 'Tumbukiza half kg.jfif',
  tullamoredew: 'Tullamore dew 1litre.png',
  tullamoredew1l: 'Tullamore dew 1litre.png',
  wineglass: 'Wine per glass.jpg',
  tanqueryrangpur1ltr: 'tanquery rangpur 1 litre.jfif',
  threebarrels1ltr: 'three barrels 1 litre.jpg',
  whitecofee: 'white coffee.jfif',
  dubhilldoubleswitch: 'dunhill double switch.jfif',
  fouthstreetwhitewineperglass: 'fourth street white wine per glass.jfif',
};

// These filenames point to a different product variant when inspected visually.
// Keep their source assets in the catalogue, but leave these inventory rows unpictured.
const inventoryNamesWithoutSafeImage = new Set([
  'asconistrawberry',
  'jimbeam750ml',
  'tuskerlitebeer',
  'whitecapcrisp',
  'woosh150058',
  'woosh1800puffs',
  'wooshvape9000puffsassorted',
]);

function publicAssetPath(file: string): string {
  return `/assets/lounge-products/${file.split('/').map(encodeURIComponent).join('/')}`;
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
    if (inventoryNamesWithoutSafeImage.has(key)) return undefined;
    const alias = inventoryNameToImageFile[key];
    const file = (alias && imageByName.get(normalizeLoungeProductName(alias))) || imageByName.get(key);
    if (file) return publicAssetPath(file);
  }

  return undefined;
}
