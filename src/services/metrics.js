const { query, getPool } = require('../db/pool');
const twitch = require('../integrations/twitch');
const { env } = require('../config/env');
const { chunk } = require('../utils/time');

async function eligibleClips() {
  return (await query(`SELECT id,external_clip_id FROM clips WHERE availability_status IN ('available','error')
    AND game_verification_status='confirmed' AND qualified_at IS NOT NULL
    AND (
      ((lower(replace(language,'_','-'))='pt' OR lower(replace(language,'_','-')) LIKE 'pt-%'
        OR lower(replace(language,'_','-'))='en' OR lower(replace(language,'_','-')) LIKE 'en-%') AND latest_view_count >= $3)
      OR
      (NOT (lower(replace(language,'_','-'))='pt' OR lower(replace(language,'_','-')) LIKE 'pt-%'
        OR lower(replace(language,'_','-'))='en' OR lower(replace(language,'_','-')) LIKE 'en-%') AND latest_view_count >= $4)
    )
    AND created_at > now()-($5 * interval '1 hour')
    AND (last_checked_at IS NULL OR last_checked_at < now() - CASE
      WHEN created_at > now()-interval '24 hours' THEN ($1 || ' minutes')::interval
      WHEN created_at > now()-interval '7 days' THEN interval '60 minutes' ELSE interval '360 minutes' END)
    ORDER BY last_checked_at NULLS FIRST LIMIT $2`, [env.metricPollIntervalMinutes, env.maxActiveClips, env.discoveryMinViews, env.discoveryOtherLanguageMinViews, env.discoveryLookbackHours])).rows;
}

async function runMetricRefresh() {
  if (!twitch.configured()) throw new Error('TWITCH_CLIENT_ID/TWITCH_CLIENT_SECRET não configurados');
  const clips = await eligibleClips();
  let processed = 0, missing = 0;
  for (const batch of chunk(clips, 100)) {
    let returned;
    try {
      returned = await twitch.getClipsByIds(batch.map((c) => c.external_clip_id));
    } catch (error) {
      await query("UPDATE clips SET availability_status='error',last_checked_at=now(),last_error=$2 WHERE id=ANY($1::uuid[])", [batch.map((c) => c.id), error.message.slice(0, 500)]);
      throw error;
    }
    const byId = new Map(returned.map((c) => [c.id, c]));
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      for (const local of batch) {
        const remote = byId.get(local.external_clip_id);
        if (!remote) {
          await client.query("UPDATE clips SET availability_status='missing',last_checked_at=now(),last_error='Não retornado pela Twitch' WHERE id=$1", [local.id]);
          missing++; continue;
        }
        await client.query("UPDATE clips SET latest_view_count=$2,last_checked_at=now(),availability_status='available',last_error=NULL WHERE id=$1", [local.id, remote.view_count]);
        await client.query("INSERT INTO clip_metrics(clip_id,view_count,source) VALUES($1,$2,'twitch_refresh')", [local.id, remote.view_count]);
        processed++;
      }
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  const retention = await query("DELETE FROM clip_metrics WHERE captured_at < now()-($1 || ' days')::interval", [env.metricRetentionDays]);
  return { processed, missing, requested: clips.length, retainedDays: env.metricRetentionDays, prunedMetrics: retention.rowCount };
}
module.exports = { eligibleClips, runMetricRefresh };
