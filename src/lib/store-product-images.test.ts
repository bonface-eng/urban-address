import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { STORE_PRODUCT_IMAGE_FILES } from '@/data/store-product-image-files';
import { getStoreProductImage } from './store-product-images';

describe('store product image catalogue', () => {
  it('includes every supplied Store Images file with a resolving public asset', () => {
    expect(STORE_PRODUCT_IMAGE_FILES).toHaveLength(147);
    for (const { publicFile } of STORE_PRODUCT_IMAGE_FILES) {
      expect(existsSync(path.join(process.cwd(), 'public', 'assets', 'store-products', publicFile))).toBe(true);
    }
  });

  it('matches direct names, reviewed spelling variants, and the extensionless power bank image', () => {
    expect(getStoreProductImage({ unit: 'STORE', name: 'back rest' })).toBe('/assets/store-products/back%20rest.jpg');
    expect(getStoreProductImage({ unit: 'STORE', name: 'car plan trim and bumper shine 500ml' }))
      .toBe('/assets/store-products/car%20plan%20trim%20and%20bumber%20shine%20500ml.jpg');
    expect(getStoreProductImage({ unit: 'STORE', name: 'Dasani I litre' })).toBe('/assets/store-products/dasani%201%20litre.jfif');
    expect(getStoreProductImage({ unit: 'STORE', name: 'Dr Marcus airfreshener' }))
      .toBe('/assets/store-products/air%20freshner%20dr%20marcus.jpg');
    expect(getStoreProductImage({ unit: 'STORE', name: 'power bank superfast' }))
      .toBe('/assets/store-products/power%20bank%20superfast.webp');
    expect(getStoreProductImage({ unit: 'STORE', name: 'flamingo tire form' }))
      .toBe('/assets/store-products/flamingo%20tire%20foam.jfif');
    expect(getStoreProductImage({ unit: 'STORE', name: 'Powerbank 22.5W' }))
      .toBe('/assets/store-products/powe%20bank%2022.5w.webp');
    expect(getStoreProductImage({ unit: 'STORE', name: 'Black & White 750ml' }))
      .toBe('/assets/store-products/black%20%26%20white%20750ml.jfif');
    expect(getStoreProductImage({ unit: 'STORE', name: 'generic airfreshner' })).toBeUndefined();
  });

  it('prefers an explicitly managed image and only resolves Store unit products', () => {
    expect(getStoreProductImage({ unit: 'STORE', name: 'back rest', image_url: 'https://cdn.example.com/item.webp' }))
      .toBe('https://cdn.example.com/item.webp');
    expect(getStoreProductImage({ unit: 'LOUNGE', name: 'back rest' })).toBeUndefined();
    expect(getStoreProductImage({ unit: 'STORE', name: 'sponge', source_category: 'Oils' }))
      .toBe('/assets/store-products/spounge%20oils.jfif');
  });
});
