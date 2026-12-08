# Urban Address product classification audit

> Recovery update: department assignments for the 158 products in the 2026-12-06 Store stocktake are superseded by [the inventory recovery reconciliation](STORE_INVENTORY_RECOVERY_2026-12-06.md). The stocktake's Unit column identifies all 158 as `STORE`; the recovery migration returns previously reclassified or review-only rows to Store. Other products are unaffected.

Audit basis: current 2026-12-06 inventory source snapshot, existing import reconciliation, current product names/categories, and visual review of all 158 supplied image files.

## Existing catalog review

- Lounge & Bar: 291 source product rows; kept in `LOUNGE`, preserving existing Drinks/Food classifications and sales/inventory IDs.
- Store source rows: 158; 39 classified as `STORE`, 115 classified as `AUTO_ACCESSORIES`, 4 held for administrator review.
- Carwash: 76 source service rows; remain in the separate Carwash services catalog and service POS.

## Store and Auto Accessories row decisions

| Source product | Existing source category | New department | New category | Subcategory | Image | Review |
|---|---|---|---|---|---|---|
| gladiator dashboard polish 450ml | Cleaning | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/gladiator dashboard polish 450ml.jpg` | No |
| ac pro flamingo 500ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/ac pro flamingo 500ml.jpg` | No |
| aero airfreshener | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/aero air freshener.jpg` | No |
| aero bathroom airfreshener | Accessories | STORE | Home & Personal | Home Fragrance | `/assets/store-products/aero bathroom airfreshener.jpg` | No |
| aero oud | blank | STORE | Home & Personal | Home Fragrance | `/assets/store-products/aero oud.jfif` | No |
| afia 500ml | blank | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/afia 500ml.jfif` | No |
| air freshner dr marcus | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/air freshner dr marcus.jpg` | No |
| airfreshner | Accessories | REVIEW | Other | Classification review | No safe match | Yes |
| anti rust spray veslee 220ml | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/anti rust spray veslee 220ml.jpg` | No |
| back rest | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/back rest.jpg` | No |
| boot organizer | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/boot organizer.jpg` | No |
| bosch wiper | Parts | AUTO_ACCESSORIES | Vehicle Parts | Replacement Parts | `/assets/store-products/bosch wiper.jpg` | No |
| buffing sponge standard | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/buffing sponge standard.jpeg` | No |
| car cover | Accessories | AUTO_ACCESSORIES | Car Accessories | Exterior Accessories | `/assets/store-products/car cover.webp` | No |
| car door edge protector 5m | Accessories | AUTO_ACCESSORIES | Car Accessories | Exterior Accessories | `/assets/store-products/car door edge protector 5m.jpg` | No |
| car fm player cz 08 | Accessories | AUTO_ACCESSORIES | Car Accessories | Vehicle Electronics | `/assets/store-products/car fm player cz 08.jpg` | No |
| car fm player cz 09 | Accessories | AUTO_ACCESSORIES | Car Accessories | Vehicle Electronics | `/assets/store-products/car fm player cz 09.jpg` | No |
| car fm player cz 10 | Accessories | AUTO_ACCESSORIES | Car Accessories | Vehicle Electronics | `/assets/store-products/car fm player cz 10.jpeg` | No |
| car fm player cz 14 | Accessories | AUTO_ACCESSORIES | Car Accessories | Vehicle Electronics | `/assets/store-products/car fm player cz 14.jpg` | No |
| car plan trim and bumper shine 500ml | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/car plan trim and bumber shine 500ml.jpg` | No |
| ceramic coating original | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/ceramic coating original.jpg` | No |
| chamois absober 430mm by 320mm | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/chamois absober 430mm by 320mm.png` | No |
| chamois absorber small | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/chamois absorber small.png` | No |
| colour magic silver black | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/colour magic silver black.jpg` | No |
| cosmopolitan | blank | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/cosmopolitan.jfif` | No |
| cosmopolitan | blank | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/cosmopolitan.jfif` | No |
| crystal coating sword pro 250ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/crystall coating sword pro 250ml.jpg` | No |
| dahboard polish gladiator 295ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/dashboard polish gladiator 295ml.jfif` | No |
| dasani 500 ml | Drinks | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/dasani 500ml.jpg` | No |
| dasani i litre | blank | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/dasani 1 litre.jfif` | No |
| dashboard cover fur | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/dashboard cover fur.jpg` | No |
| dashboard poilsh power eagle 500ml | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/dashboard polish power eagle 500ml.jpg` | No |
| dashboard polish flamingo 295ml | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/dashboard polish flamingo 295ml.jpg` | No |
| dashboard polish flamingo spray450ml | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/dashboard polish flamingo spray 450ml.jfif` | No |
| dashboard polish max romeo 500ml | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/dashboard polish max romeo 500ml.jpg` | No |
| data cable sjx 47cc | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/data cable six47cc.jfif` | No |
| data cable sjx 48 | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/data cable sjx 48.jpg` | No |
| data cable sjx 53cc | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/data cable sjx 53cc.jpg` | No |
| data cable sjx 56cc | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/data cable sjx 56cc.jpg` | No |
| degreaser hd oto 500ml | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/degreaser hd oto 500ml.jpg` | No |
| door gurd | blank | AUTO_ACCESSORIES | Car Accessories | Exterior Accessories | `/assets/store-products/door gurd.jpg` | No |
| dr marcus airfreshener | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/air freshner dr marcus.jpg` | No |
| dr marcus cockpit 750ml | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/dr marcus cockpit 750ml.webp` | No |
| dr marcus decreaser | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/dr marcus decreaser.webp` | No |
| dr marcus shining spray wax | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/dr marcus shining spray wax.webp` | No |
| dr marcus ultimate shampoo | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/dr marcus ultimate shampoo.jfif` | No |
| earphone ej 05 | Accessories | STORE | Electronics | Audio | `/assets/store-products/earphone ej 05.jfif` | No |
| earphone ej 06 | Accessories | STORE | Electronics | Audio | `/assets/store-products/earphone ej 06.jfif` | No |
| earphone ej 07 | Accessories | STORE | Electronics | Audio | `/assets/store-products/earphone ej 07.jfif` | No |
| eco fp pro fix point | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/eco fp pro fix point.jfif` | No |
| engine cleaner shield 500ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/engine cleaner shield 500ml.jpeg` | No |
| farecla g3 | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/farecla g3.png` | No |
| farecla g3 wax | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/farecla g3 wax.jpg` | No |
| fast charger ycd 03 | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/fast charger ycd 03.jfif` | No |
| fast charger ycd 10t | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/fast charger ycd 10t.jpg` | No |
| fire stop | blank | AUTO_ACCESSORIES | Vehicle Safety | Emergency & Safety | `/assets/store-products/fire stop.webp` | No |
| fire stop abri 500ml | Accessories | AUTO_ACCESSORIES | Vehicle Safety | Emergency & Safety | `/assets/store-products/fire stop abri 500ml.jpg` | No |
| first aid kit | Accessories | REVIEW | Other | Classification review | `/assets/store-products/first aid kit.jpg` | Yes |
| fix point wipers | Accessories | AUTO_ACCESSORIES | Vehicle Parts | Replacement Parts | `/assets/store-products/fix point wipers.jpg` | No |
| fixpoint wippers | Accessories | AUTO_ACCESSORIES | Vehicle Parts | Replacement Parts | `/assets/store-products/fixpoint wippers.jfif` | No |
| flag airfreshener | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/flag airfreshener.avif` | No |
| flamingo car wash shampoo | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamimgo car wash shampoo.jpg` | No |
| flamingo ceramic coating wax | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo ceramic coating wax.jpg` | No |
| flamingo colour miracle | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo color miracle.jfif` | No |
| flamingo coolant 1l | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo coolant 1 litre.jfif` | No |
| flamingo dashboard polish | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/flamingo dashboard polish.webp` | No |
| flamingo headlight restorer | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo headlight restorer.webp` | No |
| flamingo leather polish 500ml | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo leather polish.webp` | No |
| flamingo micro fiber towel | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo micro fibre towel.jfif` | No |
| flamingo plastic restorer 300ml | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo plastic restorer 300ml.webp` | No |
| flamingo polish car wax | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo polish car wax.jfif` | No |
| flamingo protect and shine 1.2l | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo protect and shine 1.2L.webp` | No |
| flamingo tire form | blank | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/flamingo tire foam.jfif` | No |
| flamingo tire gel 500ml | Accessories | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/flamingo tire gel 500ml.jfif` | No |
| flamingo tire shine 500ml | Tyres | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/flamingo tire shine 500ml.jpg` | No |
| flamingo tire shine 5l | blank | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | No safe match | No |
| flamingo wash and wax 2l | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo wash and wax 2L.jfif` | No |
| flamingo wash and wax 5l | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/flamingo wash and wax 5L.jfif` | No |
| flamingo wheel cleaner | blank | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/flamingo wheel cleaner.jfif` | No |
| floor mat | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/car floor mat.jfif` | No |
| floor mat | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/car floor mat.jfif` | No |
| formula 1 colour magic 500ml | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/formula 1 colour magic 500ml.jfif` | No |
| formula 1 fast wax 473ml | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/formula 1 fast wax 473ml.jpg` | No |
| formula 1 mr leather 237ml | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/formula 1 mr leatrher 237ml.jfif` | No |
| formula 1 polishing | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/formula 1 polishing.jfif` | No |
| getsun tire gel | blank | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/getsun tire gel.jfif` | No |
| gladiator  shine and protect | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/gladiator shine and protect.jfif` | No |
| handboss universal foam cleaner | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/handboss universal foam cleaner.jfif` | No |
| hard shell finish liquid wax turtle wax 473ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/hand shell finish liquid wax t.jfif` | No |
| headlight restorer gladiator 300ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/headligh restorer gladiator 300ml.webp` | No |
| headlight restorer turtle wax 300ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/headligh restorer turtle wax 300ml.webp` | No |
| heineken zero | Drinks | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/heineken zero.jfif` | No |
| ikeda airfreshener | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/ikedia air freshener.jfif` | No |
| insurence pocket | blank | AUTO_ACCESSORIES | Vehicle Safety | Emergency & Safety | `/assets/store-products/insuarance pocket.jfif` | No |
| jd fire 750ml | Drinks | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/JD fire 750ml.jfif` | No |
| jet black turtle wax 355ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/jet black turtle wax 355ml.jfif` | No |
| key chain box | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/key chain box.jfif` | No |
| keychain | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/key chain.jfif` | No |
| license plate frame | blank | AUTO_ACCESSORIES | Car Accessories | Exterior Accessories | `/assets/store-products/license plate frame.jfif` | No |
| lock nut washer | blank | AUTO_ACCESSORIES | Vehicle Parts | Wheel Hardware | `/assets/store-products/lock nut washer.jfif` | No |
| lock nuts normal | blank | AUTO_ACCESSORIES | Vehicle Parts | Wheel Hardware | `/assets/store-products/lock nuts normal.jfif` | No |
| long island | blank | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/long island.jfif` | No |
| maxromeo | Accessories | AUTO_ACCESSORIES | Vehicle Parts | Replacement Parts | `/assets/store-products/max romeo car.jfif` | No |
| mazda key holder | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/mazda key holder.jfif` | No |
| minute maid 400ml | Drinks | STORE | Beverages | Soft Drinks & Water | No safe match | No |
| mix go | Drinks | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/mix go.jfif` | No |
| moje auto big | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/mo je auto big.jfif` | No |
| moje auto small | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/mo je auto small.jfif` | No |
| monkey shoulder 750ml | Drinks | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/monkey shoulder 750ml.jfif` | No |
| monkey shoulder 750ml | Drinks | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/monkey shoulder 750ml.jfif` | No |
| MONKEY SHOULDER 750ML | Drinks | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/monkey shoulder 750ml.jfif` | No |
| neckband headphone | Accessories | STORE | Electronics | Audio | `/assets/store-products/neck band headphone.jfif` | No |
| oto decreaser 500ml | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/oto decreaser 500ml.jpg` | No |
| oto decreaser 5l | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/oto decreaser 5L.jfif` | No |
| Oto Degreaser | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | No safe match | No |
| power eagle dashboard shine 500ml | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/power eagle dahboard shine 500ml.jfif` | No |
| power eagle electronic cleaner 250ml | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/power eagle electronic cleaner 250ml.jfif` | No |
| power eagle tireshine 500ml | blank | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/power eagle tireshine 500ml.jfif` | No |
| powerbank 22.5w | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/powe bank 22.5w.webp` | No |
| powerbank superfast | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/power bank superfast.webp` | No |
| protetact flamingo 1.2l | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/protetact flamingo.jfif` | No |
| redbull can red | blank | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/red bull can red.jfif` | No |
| redbull red | Drinks | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/red bull red.jfif` | No |
| redbull red | Drinks | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/red bull red.jfif` | No |
| road star | Accessories | AUTO_ACCESSORIES | Car Accessories | Exterior Accessories | `/assets/store-products/road star.jfif` | No |
| rubbing compound flamingo | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/rubbing compound flamingo.jpg` | No |
| rubbing compound veslee 230g | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/rubbing compound veslee 230g.jpg` | No |
| s0da bottle 300ml | Drinks | STORE | Beverages | Beer, Spirits & Cocktails | `/assets/store-products/soda bottle 300ml.jfif` | No |
| sameili airfreshener | blank | REVIEW | Other | Classification review | No safe match | Yes |
| scratch remover gladiator | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/scratch remover gladiator.webp` | No |
| selfie stick | Accessories | STORE | Electronics | Computer Accessories | `/assets/store-products/selfie stick.webp` | No |
| shield sheen 300ml | Cleaning | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/hield sheen 300ml.png` | No |
| shoulder pad omp | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/shoulder pad OMP.webp` | No |
| soda  plastic 350ml | blank | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/soda plastic 350 ml.jfif` | No |
| soda plastic 500ml | Drinks | STORE | Beverages | Soft Drinks & Water | `/assets/store-products/soda plastic 500 ml.jfif` | No |
| sponge | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/spounge oils.jfif` | No |
| sponge | Oils | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/spounge oils.jfif` | No |
| spray paint | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/spray paint.webp` | No |
| spray paint hi stick 450ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/spray paint hi stick 450ml.jfif` | No |
| steering cover | blank | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/steering cover.jfif` | No |
| tailight | Accessories | AUTO_ACCESSORIES | Vehicle Parts | Replacement Parts | `/assets/store-products/tailight.jfif` | No |
| tissue holder | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/tissue holder.jfif` | No |
| true wireless earphones | Accessories | STORE | Electronics | Audio | `/assets/store-products/true wireless earphones.webp` | No |
| turtlewax dashboad spray | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/turtle wax dashboard spray.webp` | No |
| turtlewax jet black 500ml | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/turtle wax jet black 500ml.webp` | No |
| turtlewax polish | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/turtle wax polish.webp` | No |
| type c data cable | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/type c data cable.webp` | No |
| urban 26 | blank | REVIEW | Other | Classification review | No safe match | Yes |
| usb to type c data cable | Accessories | STORE | Electronics | Mobile Accessories | `/assets/store-products/usb to type c data cable.webp` | No |
| veslee electronic cleaner 450ml | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/veslee electronic cleaner 450ml.jfif` | No |
| veslee tire gel | blank | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/veslee tire gel.jfif` | No |
| water mark remover 500ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/water mark remover 500ml.webp` | No |
| watermark remover | blank | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/water mark remover.jfif` | No |
| wheel and tire spray cleaner pro 500ml | Cleaning | AUTO_ACCESSORIES | Car Care | Tyre & Wheel Care | `/assets/store-products/wheel and tire spray cleaner pro 500ml.jpg` | No |
| windshield washer flamingo 500ml | Accessories | AUTO_ACCESSORIES | Car Care | Cleaning, Washing & Restoration | `/assets/store-products/windshield washer flamingo 500ml.jfif` | No |
| winso airfreshener | Accessories | AUTO_ACCESSORIES | Car Accessories | Interior Accessories | `/assets/store-products/winso airfreshner.jfif` | No |
| wireless headset ts 5 | Accessories | STORE | Electronics | Audio | `/assets/store-products/wireless headset TS 5.jfif` | No |
| wireless keyboard and mouse set | Accessories | STORE | Electronics | Computer Accessories | `/assets/store-products/WIRELESS KEYBOARD AND MOUSE SET.webp` | No |

## Image audit

- Supplied files: 158.
- Clear image-to-product links integrated in the Store/Auto catalog: **147 source files** (including one confirmed legacy beverage; some repeated inventory rows share a matching product image).
- Products still missing a safe image match: `airfreshner`, `flamingo tire shine 5l`, `minute maid 400ml`, `Oto Degreaser`, `sameili airfreshener`, and `urban 26`.
- Images not auto-assigned due to duplicate/variant ambiguity, uncertain product identity, or no matching current record: **11**.
- Existing database-managed image URLs are still preferred over these static fallback images. Original `Store Images` files remain untouched.

Unmatched/ambiguous supplied images:
- `air freshner.jfif`
- `dashboard polish power eagle.jpg`
- `flamingo tire gel 5L.jfif`
- `gladiator dashboard polish 45.jfif`
- `headligh restorer gladiator 3.jfif`
- `headligh restorer turtle wax.webp`
- `oto decreaser.jfif`
- `power eagle dahboard shine.jfif`
- `power eagle electronic cleaner.jfif`
- `sameili air freshner.webp`
- `urban 26.jfif`

## Confidence and data integrity

- The source inventory rows retain their product IDs, stock, price, cost, barcode and transaction relationships. The migration updates only department/category metadata and review flags for the explicitly unresolved rows.
- Existing Store drinks and food remain Store products because the source inventory reconciliation explicitly records them as Store stock. No beverage was moved to Lounge based on product type alone.
- Auto product rows remain in the existing Store stock and register infrastructure with an authoritative separate department field, so department separation does not create replacement products or rewrite historical sales.
- At the time of this audit, rows marked `REVIEW` were omitted from Store and Auto POS catalogs. The recovery reconciliation resolves their department as `STORE` from the authoritative stocktake; source category and image uncertainties remain documented separately.

## Preserved legacy catalog exception

| Product | Department | Category | Image |
|---|---|---|---|
| Black & White 750ml | STORE | Beverages / Beer, Spirits & Cocktails | `/assets/store-products/black & white 750ml.jfif` |

This product is confirmed by the earlier Store import but is absent from the latest stocktake list. It keeps its existing product row and stock; the migration changes classification metadata only.
