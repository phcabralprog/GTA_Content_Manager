DELETE FROM clips
WHERE language IS NULL
   OR NOT (
     lower(replace(language, '_', '-')) = 'pt'
     OR lower(replace(language, '_', '-')) LIKE 'pt-%'
     OR lower(replace(language, '_', '-')) = 'en'
     OR lower(replace(language, '_', '-')) LIKE 'en-%'
   );

ALTER TABLE clips
  ADD CONSTRAINT clips_supported_language_check CHECK (
    language IS NOT NULL AND (
      lower(replace(language, '_', '-')) = 'pt'
      OR lower(replace(language, '_', '-')) LIKE 'pt-%'
      OR lower(replace(language, '_', '-')) = 'en'
      OR lower(replace(language, '_', '-')) LIKE 'en-%'
    )
  );
