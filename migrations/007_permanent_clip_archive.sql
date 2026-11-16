ALTER TABLE clips
  ADD COLUMN qualified_at timestamptz,
  ADD COLUMN qualified_view_count bigint CHECK (qualified_view_count IS NULL OR qualified_view_count >= 0),
  ADD COLUMN qualification_min_views bigint CHECK (qualification_min_views IS NULL OR qualification_min_views >= 0),
  ADD COLUMN qualification_lookback_hours integer CHECK (qualification_lookback_hours IS NULL OR qualification_lookback_hours > 0);

UPDATE clips
SET qualified_at = COALESCE(last_checked_at, first_seen_at),
    qualified_view_count = latest_view_count,
    qualification_min_views = CASE
      WHEN lower(replace(language, '_', '-')) = 'pt' OR lower(replace(language, '_', '-')) LIKE 'pt-%'
        OR lower(replace(language, '_', '-')) = 'en' OR lower(replace(language, '_', '-')) LIKE 'en-%' THEN 10000
      ELSE 30000
    END,
    qualification_lookback_hours = 5
WHERE game_verification_status = 'confirmed'
  AND created_at BETWEEN now() - interval '5 hours' AND now()
  AND (
    ((lower(replace(language, '_', '-')) = 'pt' OR lower(replace(language, '_', '-')) LIKE 'pt-%'
      OR lower(replace(language, '_', '-')) = 'en' OR lower(replace(language, '_', '-')) LIKE 'en-%') AND latest_view_count >= 10000)
    OR
    (NOT (lower(replace(language, '_', '-')) = 'pt' OR lower(replace(language, '_', '-')) LIKE 'pt-%'
      OR lower(replace(language, '_', '-')) = 'en' OR lower(replace(language, '_', '-')) LIKE 'en-%') AND latest_view_count >= 30000)
  );

DELETE FROM clips WHERE qualified_at IS NULL;

ALTER TABLE clips
  ALTER COLUMN qualified_at SET NOT NULL,
  ALTER COLUMN qualified_view_count SET NOT NULL,
  ALTER COLUMN qualification_min_views SET NOT NULL,
  ALTER COLUMN qualification_lookback_hours SET NOT NULL;

CREATE INDEX clips_qualified_at_idx ON clips(qualified_at DESC);
