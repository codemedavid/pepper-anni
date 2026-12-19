import { describe, it, expect } from 'vitest';
import {
  MAX_PROTOCOL_PHOTOS,
  isStoragePath,
  isExternalPhotoUrl,
  sanitizePhotos,
  photoRefs,
  photoStoragePaths,
  resolvePhotoUrls,
  primaryFileColumns,
  droppedStoragePaths,
} from '../../supabase/functions/_shared/protocolPhotos';

describe('shared protocol photo rules', () => {
  it('allows two photos per protocol', () => {
    expect(MAX_PROTOCOL_PHOTOS).toBe(2);
  });

  describe('isStoragePath / isExternalPhotoUrl', () => {
    it('accepts flat object paths and rejects traversal or folders', () => {
      expect(isStoragePath('1700000000-abc123.jpg')).toBe(true);
      expect(isStoragePath('../secret.jpg')).toBe(false);
      expect(isStoragePath('folder/a.jpg')).toBe(false);
      expect(isStoragePath('')).toBe(false);
    });

    it('accepts legacy https URLs but not public Supabase storage URLs', () => {
      expect(isExternalPhotoUrl('https://ik.imagekit.io/x/aod5.jpg')).toBe(true);
      expect(isExternalPhotoUrl('http://ik.imagekit.io/x/aod5.jpg')).toBe(false);
      expect(isExternalPhotoUrl('javascript:alert(1)')).toBe(false);
      expect(
        isExternalPhotoUrl('https://ref.supabase.co/storage/v1/object/public/protocol-files/a.jpg'),
      ).toBe(false);
    });
  });

  describe('sanitizePhotos', () => {
    it('keeps valid paths and URLs in order and drops blanks', () => {
      expect(sanitizePhotos(['a-1.jpg', '', 'https://ik.imagekit.io/x/b.jpg'])).toEqual([
        'a-1.jpg',
        'https://ik.imagekit.io/x/b.jpg',
      ]);
    });

    it('removes duplicates', () => {
      expect(sanitizePhotos(['a-1.jpg', 'a-1.jpg'])).toEqual(['a-1.jpg']);
    });

    it('rejects more than two photos', () => {
      expect(() => sanitizePhotos(['a.jpg', 'b.jpg', 'c.jpg'])).toThrow('at most 2 photos');
    });

    it('rejects invalid entries and non-arrays', () => {
      expect(() => sanitizePhotos(['../x.jpg'])).toThrow('Invalid photo');
      expect(() => sanitizePhotos('a.jpg')).toThrow('photos must be a list');
    });

    it('treats null as no photos', () => {
      expect(sanitizePhotos(null)).toEqual([]);
    });
  });

  describe('photoRefs', () => {
    it('returns the photos column when set', () => {
      expect(photoRefs({ content_type: 'image', photos: ['a.jpg', 'b.jpg'], file_path: 'a.jpg' })).toEqual([
        'a.jpg',
        'b.jpg',
      ]);
    });

    it('falls back to the legacy single file for image protocols', () => {
      expect(photoRefs({ content_type: 'image', photos: [], file_path: 'old.jpg' })).toEqual(['old.jpg']);
      expect(photoRefs({ content_type: 'image', file_url: 'https://ik.imagekit.io/x/old.jpg' })).toEqual([
        'https://ik.imagekit.io/x/old.jpg',
      ]);
    });

    it('returns nothing for text and file protocols', () => {
      expect(photoRefs({ content_type: 'file', file_path: 'doc.pdf' })).toEqual([]);
      expect(photoRefs({ content_type: 'text', photos: ['a.jpg'] })).toEqual([]);
    });
  });

  describe('photoStoragePaths', () => {
    it('collects unique storage paths from photos and file_path, skipping URLs', () => {
      const rows = [
        { content_type: 'image', photos: ['a.jpg', 'https://ik.imagekit.io/x/b.jpg'], file_path: 'a.jpg' },
        { content_type: 'file', file_path: 'doc.pdf' },
        { content_type: 'image', photos: ['c.jpg'] },
      ];
      expect(photoStoragePaths(rows).sort()).toEqual(['a.jpg', 'c.jpg', 'doc.pdf']);
    });
  });

  describe('resolvePhotoUrls', () => {
    const signed = new Map([['a.jpg', 'https://signed/a'], ['b.jpg', 'https://signed/b']]);

    it('maps paths to signed URLs and keeps legacy URLs, in order', () => {
      expect(resolvePhotoUrls(['b.jpg', 'https://ik.imagekit.io/x/c.jpg', 'a.jpg'], signed)).toEqual([
        'https://signed/b',
        'https://ik.imagekit.io/x/c.jpg',
        'https://signed/a',
      ]);
    });

    it('returns null for a path that could not be signed', () => {
      expect(resolvePhotoUrls(['missing.jpg'], signed)).toEqual([null]);
    });
  });

  describe('primaryFileColumns', () => {
    it('mirrors photo 1 into file_path for storage paths', () => {
      expect(primaryFileColumns(['a.jpg', 'b.jpg'])).toEqual({ file_path: 'a.jpg', file_url: null });
    });

    it('mirrors photo 1 into file_url for legacy URLs', () => {
      expect(primaryFileColumns(['https://ik.imagekit.io/x/a.jpg'])).toEqual({
        file_path: null,
        file_url: 'https://ik.imagekit.io/x/a.jpg',
      });
    });

    it('clears both when there are no photos', () => {
      expect(primaryFileColumns([])).toEqual({ file_path: null, file_url: null });
    });
  });
});

describe('droppedStoragePaths', () => {
  it('returns the old photo when it is replaced by another image', () => {
    const before = { content_type: 'image', photos: ['old-1.jpg', 'keep-2.jpg'], file_path: 'old-1.jpg' };
    const after = { content_type: 'image', photos: ['new-1.jpg', 'keep-2.jpg'], file_path: 'new-1.jpg' };
    expect(droppedStoragePaths(before, after)).toEqual(['old-1.jpg']);
  });

  it('returns a removed photo 2', () => {
    const before = { content_type: 'image', photos: ['a.jpg', 'b.jpg'], file_path: 'a.jpg' };
    const after = { content_type: 'image', photos: ['a.jpg'], file_path: 'a.jpg' };
    expect(droppedStoragePaths(before, after)).toEqual(['b.jpg']);
  });

  it('returns a replaced file attachment', () => {
    expect(droppedStoragePaths({ content_type: 'file', file_path: 'v1.pdf' }, { content_type: 'file', file_path: 'v2.pdf' }))
      .toEqual(['v1.pdf']);
  });

  it('returns every file when the protocol switches to text', () => {
    const before = { content_type: 'image', photos: ['a.jpg', 'b.jpg'], file_path: 'a.jpg' };
    expect(droppedStoragePaths(before, { content_type: 'text', photos: [], file_path: null }).sort()).toEqual(['a.jpg', 'b.jpg']);
  });

  it('returns nothing when photos are only reordered or unchanged', () => {
    const before = { content_type: 'image', photos: ['a.jpg', 'b.jpg'], file_path: 'a.jpg' };
    const after = { content_type: 'image', photos: ['b.jpg', 'a.jpg'], file_path: 'b.jpg' };
    expect(droppedStoragePaths(before, after)).toEqual([]);
  });

  it('never returns legacy external URLs (they are not in our bucket)', () => {
    const before = { content_type: 'image', photos: ['https://ik.imagekit.io/x/old.jpg'], file_url: 'https://ik.imagekit.io/x/old.jpg' };
    const after = { content_type: 'image', photos: ['new.jpg'], file_path: 'new.jpg' };
    expect(droppedStoragePaths(before, after)).toEqual([]);
  });
});
