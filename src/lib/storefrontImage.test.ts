// @vitest-environment node
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import images from './productImages.json';
import { storefrontImage } from './storefrontImage';

it('maps every exported product to its published image', () => {
  for (const [id, { original, src }] of Object.entries(images)) {
    expect(storefrontImage({ id, image_url: original })).toBe(src);
    expect(existsSync(join(process.cwd(), 'public', src))).toBe(true);
  }
});

it('preserves changed photos and products outside the export', () => {
  const [id] = Object.keys(images);
  expect(storefrontImage({ id, image_url: '/replacement.jpg' })).toBe('/replacement.jpg');
  expect(storefrontImage({ id: 'new', image_url: '/new.jpg' })).toBe('/new.jpg');
});
