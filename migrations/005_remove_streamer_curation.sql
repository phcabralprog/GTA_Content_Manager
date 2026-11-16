DELETE FROM system_settings WHERE key = 'suggested_streamers';

DROP TABLE IF EXISTS account_streamers;
DROP INDEX IF EXISTS streamers_platform_login_idx;

ALTER TABLE streamers
  DROP COLUMN IF EXISTS login,
  DROP COLUMN IF EXISTS broadcast_language,
  DROP COLUMN IF EXISTS discovery_status;

DELETE FROM discovery_checkpoints WHERE strategy <> 'game';

ALTER TABLE discovery_checkpoints
  DROP CONSTRAINT IF EXISTS discovery_checkpoints_strategy_check;

ALTER TABLE discovery_checkpoints
  ADD CONSTRAINT discovery_checkpoints_strategy_check CHECK (strategy = 'game');
