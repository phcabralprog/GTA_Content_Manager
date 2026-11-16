ALTER TABLE clips
  ADD COLUMN IF NOT EXISTS game_name text;

DELETE FROM system_settings
WHERE key = 'gta_game';

DELETE FROM discovery_checkpoints
WHERE source_key NOT LIKE 'top-category:%';
