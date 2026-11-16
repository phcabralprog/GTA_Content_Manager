ALTER TABLE clips DROP CONSTRAINT IF EXISTS clips_supported_language_check;

ALTER TABLE clips
  ADD CONSTRAINT clips_language_required_check CHECK (
    language IS NOT NULL AND btrim(language) <> ''
  );
