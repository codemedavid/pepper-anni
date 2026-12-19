/*
  # Protocol photos: up to two photos per image protocol

  Each peptide + strength (e.g. "AOD 9604 5 mg", "AOD 9604 10 mg") can have its protocol as two photos
  (page 1 + page 2 of the poster).

  - `protocols.photos text[]` holds, in display order, object paths inside the private `protocol-files`
    bucket, or legacy externally hosted https URLs (ImageKit uploads from before the lockdown).
  - At most 2 entries (CHECK constraint). Photo 1 stays mirrored in `file_path` / `file_url` by the
    `protocol-admin` edge function so older readers keep working.
  - Existing image protocols are backfilled with their single file as photo 1.
  - Changing photos bumps `protocols.version` like any other content change.

  Requires 20261102000000_protocol_foundation.sql and 20261102000200_protocol_lockdown.sql.
  Additive and idempotent. The table stays service-role only (no new grants or policies).
*/

ALTER TABLE public.protocols ADD COLUMN IF NOT EXISTS photos TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE public.protocols DROP CONSTRAINT IF EXISTS protocols_photos_max_two;
ALTER TABLE public.protocols
  ADD CONSTRAINT protocols_photos_max_two CHECK (cardinality(photos) <= 2);

-- Backfill: existing single-image protocols become photo 1.
UPDATE public.protocols
   SET photos = ARRAY[COALESCE(file_path, file_url)]
 WHERE content_type = 'image'
   AND cardinality(photos) = 0
   AND (
     file_path IS NOT NULL
     OR (file_url ~ '^https://' AND file_url NOT LIKE '%/storage/v1/object/public/%')
   );

-- Version bump now also tracks photo changes.
CREATE OR REPLACE FUNCTION public.protocols_bump_version()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.name, NEW.category, NEW.dosage, NEW.frequency, NEW.duration, NEW.notes, NEW.storage,
      NEW.content_type, NEW.file_url, NEW.file_path, NEW.photos)
     IS DISTINCT FROM
     (OLD.name, OLD.category, OLD.dosage, OLD.frequency, OLD.duration, OLD.notes, OLD.storage,
      OLD.content_type, OLD.file_url, OLD.file_path, OLD.photos) THEN
    NEW.version := COALESCE(OLD.version, 1) + 1;
  END IF;
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

-- Speeds up the "is this storage object still used?" check when a protocol is deleted.
CREATE INDEX IF NOT EXISTS idx_protocols_photos ON public.protocols USING GIN (photos);
