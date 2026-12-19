// Shared rules for image protocols with up to two photos (e.g. two poster pages for "AOD 5 mg").
// Pure functions, no Deno APIs, so vitest can import this file directly.
//
// `protocols.photos` holds, in display order, either:
//   - an object path inside the private `protocol-files` bucket (served through signed URLs), or
//   - a legacy externally hosted https URL (e.g. ImageKit uploads from before the lockdown).
// Photo 1 is mirrored into the legacy `file_path` / `file_url` columns so older readers keep working.

export const MAX_PROTOCOL_PHOTOS = 2;

/** Safe object path produced by `create_upload_url` (no traversal, no folders). */
export const STORAGE_PATH_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/;
const MAX_URL_LENGTH = 2000;
// Public Supabase Storage URLs stop working once the bucket is private, so they are never valid photos.
const PUBLIC_STORAGE_MARKER = '/storage/v1/object/public/';

export interface PhotoRow {
  content_type?: string | null;
  photos?: string[] | null;
  file_path?: string | null;
  file_url?: string | null;
}

export function isStoragePath(value: unknown): value is string {
  return typeof value === 'string' && STORAGE_PATH_RE.test(value);
}

export function isExternalPhotoUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_URL_LENGTH &&
    /^https:\/\//i.test(value) &&
    !value.includes(PUBLIC_STORAGE_MARKER)
  );
}

/** Validates an admin-supplied photo list. Throws an Error with a user-facing message when invalid. */
export function sanitizePhotos(input: unknown): string[] {
  if (input === null || input === undefined) return [];
  if (!Array.isArray(input)) throw new Error('photos must be a list');
  const cleaned = input.filter((v) => v !== '' && v !== null && v !== undefined);
  for (const value of cleaned) {
    if (!isStoragePath(value) && !isExternalPhotoUrl(value)) throw new Error('Invalid photo');
  }
  const unique = [...new Set(cleaned as string[])];
  if (unique.length > MAX_PROTOCOL_PHOTOS) {
    throw new Error(`A protocol can have at most ${MAX_PROTOCOL_PHOTOS} photos`);
  }
  return unique;
}

/** The photos to show for a row, falling back to the legacy single file for older image protocols. */
export function photoRefs(row: PhotoRow): string[] {
  if (row.content_type !== 'image') return [];
  const photos = (row.photos ?? []).filter((p) => isStoragePath(p) || isExternalPhotoUrl(p));
  if (photos.length) return photos.slice(0, MAX_PROTOCOL_PHOTOS);
  if (isStoragePath(row.file_path)) return [row.file_path];
  if (isExternalPhotoUrl(row.file_url)) return [row.file_url];
  return [];
}

/** Every private object path referenced by these rows (photos + legacy file_path), de-duplicated. */
export function photoStoragePaths(rows: PhotoRow[]): string[] {
  const paths = new Set<string>();
  for (const row of rows) {
    for (const ref of photoRefs(row)) if (isStoragePath(ref)) paths.add(ref);
    if (isStoragePath(row.file_path)) paths.add(row.file_path);
  }
  return [...paths];
}

/**
 * Private objects a save stopped using (a photo replaced by another image, photo 2 removed, a file
 * attachment replaced, or a switch to text). Legacy external URLs are never returned: they are not ours.
 */
export function droppedStoragePaths(before: PhotoRow, after: PhotoRow): string[] {
  const kept = new Set(photoStoragePaths([after]));
  return photoStoragePaths([before]).filter((path) => !kept.has(path));
}

/** Display URLs aligned with `refs`: signed URL for paths (null if signing failed), legacy URLs as-is. */
export function resolvePhotoUrls(refs: string[], signed: Map<string, string>): (string | null)[] {
  return refs.map((ref) => (isStoragePath(ref) ? signed.get(ref) ?? null : ref));
}

/** Legacy single-file columns derived from photo 1. */
export function primaryFileColumns(photos: string[]): { file_path: string | null; file_url: string | null } {
  const first = photos[0];
  return {
    file_path: isStoragePath(first) ? first : null,
    file_url: isExternalPhotoUrl(first) ? first : null,
  };
}
