CREATE TABLE clip_accounts (
  account_id uuid NOT NULL REFERENCES managed_accounts(id) ON DELETE CASCADE,
  clip_id uuid NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  assignment_source text NOT NULL DEFAULT 'language' CHECK (assignment_source IN ('language','manual')),
  source_language text,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id, clip_id)
);

CREATE INDEX clip_accounts_clip_idx ON clip_accounts(clip_id);

INSERT INTO clip_accounts(account_id, clip_id, assignment_source, source_language)
SELECT a.id, c.id, 'language', c.language
FROM clips c
JOIN managed_accounts a ON a.slug = CASE
  WHEN lower(replace(c.language, '_', '-')) = 'pt'
    OR lower(replace(c.language, '_', '-')) LIKE 'pt-%' THEN 'gta_todo_momento'
  WHEN lower(replace(c.language, '_', '-')) = 'en'
    OR lower(replace(c.language, '_', '-')) LIKE 'en-%' THEN 'gta_central'
  ELSE NULL
END
ON CONFLICT(account_id, clip_id) DO NOTHING;
