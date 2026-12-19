// Admin-side helpers for the (up to) two photo slots of an image protocol.
// The server rules (validation, signing) live in supabase/functions/_shared/protocolPhotos.ts.
import type { Protocol } from '../hooks/useProtocols';

export const MAX_PROTOCOL_PHOTOS = 2;

/** One photo slot in the admin protocol form. */
export interface PhotoSlot {
    /** Saved photo: storage path or legacy URL, sent back to the server unchanged. */
    ref: string | null;
    /** URL to preview the saved photo (signed URL or legacy URL). */
    url: string | null;
    /** Newly chosen file, uploaded on save (replaces `ref`). */
    file: File | null;
    /** Local object URL preview for `file`. */
    preview: string | null;
}

export type PhotoSource = Partial<Pick<Protocol, 'photos' | 'photo_urls' | 'file_path' | 'file_url' | 'signed_url'>>;

export const emptyPhotoSlot = (): PhotoSlot => ({ ref: null, url: null, file: null, preview: null });

/** Two slots, filled from the saved photos (or the legacy single image as photo 1). */
export function createPhotoSlots(source: PhotoSource = {}): PhotoSlot[] {
    const saved = source.photos?.length
        ? source.photos.map((ref, i) => ({ ref, url: source.photo_urls?.[i] ?? null }))
        : legacyPhoto(source);
    return Array.from({ length: MAX_PROTOCOL_PHOTOS }, (_, i) => ({
        ...emptyPhotoSlot(),
        ...(saved[i] ?? {}),
    }));
}

function legacyPhoto(source: PhotoSource): { ref: string; url: string | null }[] {
    if (source.file_path) return [{ ref: source.file_path, url: source.signed_url ?? null }];
    if (source.file_url) return [{ ref: source.file_url, url: source.file_url }];
    return [];
}

export const hasPhoto = (slot: PhotoSlot): boolean => Boolean(slot.file || slot.ref);

/** Uploads new files and returns the ordered photo list to save (empty slots are dropped). */
export async function buildPhotoList(
    slots: PhotoSlot[],
    upload: (file: File) => Promise<string>,
): Promise<string[]> {
    const photos: string[] = [];
    for (const slot of slots) {
        if (slot.file) photos.push(await upload(slot.file));
        else if (slot.ref) photos.push(slot.ref);
    }
    return photos;
}
