ALTER TABLE clip_accounts
  DROP COLUMN IF EXISTS assignment_source,
  DROP COLUMN IF EXISTS source_language,
  DROP COLUMN IF EXISTS assigned_at;

ALTER TABLE discovery_checkpoints
  DROP CONSTRAINT IF EXISTS discovery_checkpoints_pkey,
  DROP CONSTRAINT IF EXISTS discovery_checkpoints_strategy_check,
  DROP COLUMN IF EXISTS strategy;

ALTER TABLE discovery_checkpoints
  ADD PRIMARY KEY(source_key);
