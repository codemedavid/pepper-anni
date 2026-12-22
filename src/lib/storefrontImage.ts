import images from './productImages.json';
import type { Product } from '../types';

const catalog: Record<string, { original: string; src: string }> = images;

// Only replace photos from the catalog export. Later admin uploads take precedence.
export function storefrontImage(product: Pick<Product, 'id' | 'image_url'>): string | undefined {
  const image = catalog[product.id];
  return image && product.image_url === image.original ? image.src : product.image_url || undefined;
}
