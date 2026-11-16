CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE managed_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  display_name text NOT NULL,
  region text NOT NULL CHECK (region IN ('NORTH_AMERICA', 'BRAZIL')),
  preferred_language text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE streamers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL DEFAULT 'twitch' CHECK (platform = 'twitch'),
  external_broadcaster_id text NOT NULL,
  login text,
  display_name text NOT NULL,
  broadcast_language text,
  discovery_status text NOT NULL DEFAULT 'pending' CHECK (discovery_status IN ('pending','approved','ignored')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(platform, external_broadcaster_id)
);
CREATE UNIQUE INDEX streamers_platform_login_idx ON streamers(platform, lower(login));

CREATE TABLE account_streamers (
  account_id uuid NOT NULL REFERENCES managed_accounts(id) ON DELETE CASCADE,
  streamer_id uuid NOT NULL REFERENCES streamers(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id, streamer_id)
);

CREATE TABLE clips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform text NOT NULL DEFAULT 'twitch' CHECK (platform = 'twitch'),
  external_clip_id text NOT NULL,
  broadcaster_id text NOT NULL,
  game_id text,
  title text NOT NULL,
  url text NOT NULL,
  embed_url text,
  thumbnail_url text,
  language text,
  created_at timestamptz NOT NULL,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_checked_at timestamptz,
  duration numeric(10,3) CHECK (duration IS NULL OR duration >= 0),
  latest_view_count bigint CHECK (latest_view_count IS NULL OR latest_view_count >= 0),
  game_verification_status text NOT NULL DEFAULT 'unverified' CHECK (game_verification_status IN ('confirmed','unverified','mismatch')),
  availability_status text NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available','missing','error')),
  last_error text,
  UNIQUE(platform, external_clip_id)
);
CREATE INDEX clips_created_at_idx ON clips(created_at DESC);
CREATE INDEX clips_first_seen_idx ON clips(first_seen_at DESC);
CREATE INDEX clips_broadcaster_idx ON clips(broadcaster_id);
CREATE INDEX clips_game_status_idx ON clips(game_verification_status, game_id);
CREATE INDEX clips_latest_views_idx ON clips(latest_view_count DESC);

CREATE TABLE clip_metrics (
  id bigserial PRIMARY KEY,
  clip_id uuid NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  captured_at timestamptz NOT NULL DEFAULT now(),
  view_count bigint NOT NULL CHECK (view_count >= 0),
  source text NOT NULL CHECK (source IN ('twitch_discovery','twitch_refresh'))
);
CREATE INDEX clip_metrics_clip_captured_idx ON clip_metrics(clip_id, captured_at DESC);

CREATE TABLE clip_favorites (
  account_id uuid NOT NULL REFERENCES managed_accounts(id) ON DELETE CASCADE,
  clip_id uuid NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id, clip_id)
);
CREATE TABLE clip_ignored (
  account_id uuid NOT NULL REFERENCES managed_accounts(id) ON DELETE CASCADE,
  clip_id uuid NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(account_id, clip_id)
);

CREATE TABLE automation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_type text NOT NULL CHECK (job_type IN ('discover','refresh_metrics')),
  status text NOT NULL CHECK (status IN ('queued','running','success','failed','skipped')),
  trigger_source text NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual','cron','cli')),
  started_at timestamptz,
  finished_at timestamptz,
  processed_count integer NOT NULL DEFAULT 0 CHECK (processed_count >= 0),
  error_summary text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX automation_jobs_type_created_idx ON automation_jobs(job_type, created_at DESC);

CREATE TABLE discovery_checkpoints (
  strategy text NOT NULL CHECK (strategy IN ('game','broadcaster')),
  source_key text NOT NULL,
  completed_through timestamptz,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','complete','incomplete','failed')),
  last_window_start timestamptz,
  last_window_end timestamptz,
  result_count integer NOT NULL DEFAULT 0,
  truncated boolean NOT NULL DEFAULT false,
  error_summary text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(strategy, source_key)
);

CREATE TABLE system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE admin_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_sessions (
  sid varchar NOT NULL PRIMARY KEY,
  sess json NOT NULL,
  expire timestamptz NOT NULL
);
CREATE INDEX user_sessions_expire_idx ON user_sessions(expire);

INSERT INTO managed_accounts(slug, display_name, region, preferred_language) VALUES
  ('gta_central', 'GTA Central', 'NORTH_AMERICA', 'en'),
  ('gta_todo_momento', 'GTA a Todo Momento', 'BRAZIL', 'pt-BR')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO system_settings(key, value) VALUES
  ('gta_game', '{"id":null,"name":"Grand Theft Auto VI","verified":false}'::jsonb),
  ('viral_score_weights', '{"recentGrowth":45,"acceleration":20,"consistency":15,"recency":10,"views":10,"version":"1.0"}'::jsonb),
  ('suggested_streamers', '{"gta_central":["KaiCenat","IShowSpeed","xQc"],"gta_todo_momento":["Alanzoka","Cellbit","Casimiro"]}'::jsonb)
ON CONFLICT (key) DO NOTHING;
