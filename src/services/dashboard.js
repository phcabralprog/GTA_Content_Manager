const { query } = require('../db/pool');
const { accountBySlug, listClips } = require('./clips');
const twitch = require('../integrations/twitch');
const { env } = require('../config/env');

async function dashboard(slug) {
  const account = await accountBySlug(slug);
  const stats = (await query(`SELECT
    count(DISTINCT s.id)::int streamers,
    count(DISTINCT c.id)::int confirmed_clips,
    count(DISTINCT c.id) FILTER (WHERE c.first_seen_at>=now()-($4 * interval '1 hour'))::int new_in_window
    FROM clips c JOIN streamers s ON s.external_broadcaster_id=c.broadcaster_id
    JOIN clip_accounts ca ON ca.clip_id=c.id AND ca.account_id=$1
    LEFT JOIN clip_ignored ci ON ci.clip_id=c.id AND ci.account_id=$1
    WHERE c.game_verification_status='confirmed' AND c.qualified_at IS NOT NULL AND c.availability_status='available'
      AND (
        ((lower(replace(c.language,'_','-'))='pt' OR lower(replace(c.language,'_','-')) LIKE 'pt-%'
          OR lower(replace(c.language,'_','-'))='en' OR lower(replace(c.language,'_','-')) LIKE 'en-%') AND c.latest_view_count>=$2)
        OR
        (NOT (lower(replace(c.language,'_','-'))='pt' OR lower(replace(c.language,'_','-')) LIKE 'pt-%'
          OR lower(replace(c.language,'_','-'))='en' OR lower(replace(c.language,'_','-')) LIKE 'en-%') AND c.latest_view_count>=$3)
      )
      AND c.created_at>=now()-($4 * interval '1 hour')
      AND ci.clip_id IS NULL`, [account.id, env.discoveryMinViews, env.discoveryOtherLanguageMinViews, env.discoveryLookbackHours])).rows[0];
  const [ranking, lastJob, incomplete, failures] = await Promise.all([
    listClips({ account: slug, sort: 'trending', limit: 5, page: 1 }),
    query("SELECT * FROM automation_jobs ORDER BY created_at DESC LIMIT 1"),
    query("SELECT count(*)::int count FROM discovery_checkpoints WHERE status IN ('incomplete','failed')"),
    query("SELECT count(*)::int count FROM automation_jobs WHERE status='failed' AND created_at>now()-interval '24 hours'")
  ]);
  return {
    account,
    criteria: {
      topCategoryCount: env.discoveryTopCategoryCount,
      clipsPerCategory: env.discoveryClipsPerCategory,
      minViews: env.discoveryMinViews,
      otherLanguageMinViews: env.discoveryOtherLanguageMinViews,
      lookbackHours: env.discoveryLookbackHours
    },
    stats,
    trending: ranking.data,
    synchronization: lastJob.rows[0] || null,
    incompleteWindows: incomplete.rows[0].count,
    failures24h: failures.rows[0].count,
    twitch: { configured: twitch.configured(), rateLimit: twitch.rateLimit }
  };
}
module.exports = { dashboard };
