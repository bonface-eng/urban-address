import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOUNGE_PRODUCT_IMAGE_FILES } from '@/data/lounge-product-image-files';
import { getLoungeProductImage, normalizeLoungeProductName } from './lounge-product-images';

describe('lounge product image catalogue', () => {
  it('includes every supplied image file in the public asset folder', () => {
    expect(LOUNGE_PRODUCT_IMAGE_FILES).toHaveLength(269);
    for (const { publicFile } of LOUNGE_PRODUCT_IMAGE_FILES) {
      expect(existsSync(path.join(process.cwd(), 'public', 'assets', 'lounge-products', publicFile))).toBe(true);
    }
  });

  it('matches normalized catalogue names and the reviewed spelling aliases', () => {
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'African tea' })).toBe(
      '/assets/lounge-products/African%20Tea.jpg'
    );
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'Asconi Red 750 ml' })).toBe(
      '/assets/lounge-products/Asconu%20Red%20750ml.webp'
    );
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'MANYATTA CAN 330ML' })).toBe(
      '/assets/lounge-products/Manyatta%20can%2033oml.jpg'
    );
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'Kizomba beef 1/2kg' })).toBe(
      '/assets/lounge-products/Kizomba%20beef%201kg.jpg'
    );
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'Tullamore Dew' })).toBe(
      '/assets/lounge-products/Tullamore%20dew%201litre.png'
    );
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'heineken zero btl' })).toBeUndefined();
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'Asconi Strawberry' })).toBeUndefined();
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'Jim beam 750ml' })).toBeUndefined();
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'Tusker Lite BEER' })).toBeUndefined();
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'White Cap Crisp' })).toBeUndefined();
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'WOOSH 1800 PUFFS' })).toBeUndefined();
    expect(normalizeLoungeProductName('Beef 1/2 (Dry/Wet)')).toBe('beef12drywet');
    expect(normalizeLoungeProductName('K.O Cider Bottle')).toBe('kociderbottle');
    expect(normalizeLoungeProductName('J.D Fire 750ml')).toBe('jdfire750ml');
  });

  it('prefers an explicitly managed image and does not assign lounge assets to other units', () => {
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'African Tea', image_url: 'https://cdn.example.com/tea.webp' }))
      .toBe('https://cdn.example.com/tea.webp');
    expect(getLoungeProductImage({ unit: 'STORE', name: 'African Tea' })).toBeUndefined();
  });
});
