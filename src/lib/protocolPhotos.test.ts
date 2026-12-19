import { describe, it, expect, vi } from 'vitest';
import { createPhotoSlots, hasPhoto, buildPhotoList, emptyPhotoSlot } from './protocolPhotos';

const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

describe('createPhotoSlots', () => {
  it('always returns two slots', () => {
    expect(createPhotoSlots()).toEqual([emptyPhotoSlot(), emptyPhotoSlot()]);
  });

  it('fills slots from saved photos with their preview URLs', () => {
    const slots = createPhotoSlots({
      photos: ['a.jpg', 'b.jpg'],
      photo_urls: ['https://signed/a', null],
    });
    expect(slots[0]).toMatchObject({ ref: 'a.jpg', url: 'https://signed/a', file: null });
    expect(slots[1]).toMatchObject({ ref: 'b.jpg', url: null, file: null });
  });

  it('falls back to the legacy single image as photo 1', () => {
    const slots = createPhotoSlots({ file_path: 'old.jpg', signed_url: 'https://signed/old', file_url: null });
    expect(slots[0]).toMatchObject({ ref: 'old.jpg', url: 'https://signed/old' });
    expect(hasPhoto(slots[1])).toBe(false);
  });

  it('uses a legacy external URL as both ref and preview', () => {
    const slots = createPhotoSlots({ file_url: 'https://ik.imagekit.io/x/old.jpg' });
    expect(slots[0]).toMatchObject({ ref: 'https://ik.imagekit.io/x/old.jpg', url: 'https://ik.imagekit.io/x/old.jpg' });
  });
});

describe('hasPhoto', () => {
  it('is true for a saved photo or a newly chosen file', () => {
    expect(hasPhoto({ ...emptyPhotoSlot(), ref: 'a.jpg' })).toBe(true);
    expect(hasPhoto({ ...emptyPhotoSlot(), file: file('a.jpg') })).toBe(true);
    expect(hasPhoto(emptyPhotoSlot())).toBe(false);
  });
});

describe('buildPhotoList', () => {
  it('uploads new files, keeps saved photos, and preserves order', async () => {
    const upload = vi.fn().mockResolvedValue('new-2.jpg');
    const photos = await buildPhotoList(
      [{ ...emptyPhotoSlot(), ref: 'saved-1.jpg' }, { ...emptyPhotoSlot(), file: file('p2.jpg') }],
      upload,
    );
    expect(photos).toEqual(['saved-1.jpg', 'new-2.jpg']);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('skips empty slots', async () => {
    const upload = vi.fn();
    const photos = await buildPhotoList([{ ...emptyPhotoSlot(), ref: 'a.jpg' }, emptyPhotoSlot()], upload);
    expect(photos).toEqual(['a.jpg']);
    expect(upload).not.toHaveBeenCalled();
  });

  it('replaces a saved photo when a new file is chosen for that slot', async () => {
    const upload = vi.fn().mockResolvedValue('replacement.jpg');
    const photos = await buildPhotoList([{ ...emptyPhotoSlot(), ref: 'old.jpg', file: file('new.jpg') }], upload);
    expect(photos).toEqual(['replacement.jpg']);
  });

  it('propagates upload errors', async () => {
    const upload = vi.fn().mockRejectedValue(new Error('File must be less than 25MB'));
    await expect(buildPhotoList([{ ...emptyPhotoSlot(), file: file('big.jpg') }], upload)).rejects.toThrow('25MB');
  });
});
