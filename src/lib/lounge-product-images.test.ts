import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOUNGE_PRODUCT_IMAGE_FILES } from '@/data/lounge-product-image-files';
import { getLoungeProductImage, normalizeLoungeProductName } from './lounge-product-images';

describe('lounge product image catalogue', () => {
  it('includes every supplied image file in the public asset folder', () => {
    expect(LOUNGE_PRODUCT_IMAGE_FILES).toHaveLength(132);
    for (const file of LOUNGE_PRODUCT_IMAGE_FILES) {
      expect(existsSync(path.join(process.cwd(), 'public', 'assets', 'lounge-products', file))).toBe(true);
    }
  });

  it('matches normalized catalogue names and the reviewed spelling aliases', () => {
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'African tea' })).toBe(
      '/assets/lounge-products/African%20Tea.jpg'
    );
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'Asconi Red 750 ml' })).toBe(
      '/assets/lounge-products/Asconu%20Red%20750ml.webp'
    );
    expect(normalizeLoungeProductName('Beef 1/2 (Dry/Wet)')).toBe('beef12drywet');
  });

  it('prefers an explicitly managed image and does not assign lounge assets to other units', () => {
    expect(getLoungeProductImage({ unit: 'LOUNGE', name: 'African Tea', image_url: 'https://cdn.example.com/tea.webp' }))
      .toBe('https://cdn.example.com/tea.webp');
    expect(getLoungeProductImage({ unit: 'STORE', name: 'African Tea' })).toBeUndefined();
  });
});
