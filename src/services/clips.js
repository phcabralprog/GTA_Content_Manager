const { query } = require('../db/pool');
const { getSetting } = require('./settings');
const { DEFAULT_WEIGHTS, scoreCohort } = require('./viral-score');
const { HttpError } = require('../utils/http-error');
const { env } = require('../config/env');

async function accountBySlug(slug) {
  const result = await query('SELECT * FROM managed_accounts WHERE slug=$1', [slug]);
  if (!result.rowCount) throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'Conta de curadoria não encontrada');
  return result.rows[0];
}

async function metricsFor(ids) {
  if (!ids.length) return new Map();
  const rows = (await query(`SELECT clip_id,captured_at,view_count,source FROM clip_metrics WHERE clip_id=ANY($1::uuid[]) ORDER BY captured_at`, [ids])).rows;
  const map = new Map(ids.map((id) => [id, []]));
  for (const row of rows) map.get(row.clip_id)?.push(row);
  return map;
}

async function listClips(options) {
  const account = await accountBySlug(options.account);
  const params = [account.id];
  const conditions = [
    'ca.account_id=$1',
    "c.game_verification_status='confirmed'",
    'c.qualified_at IS NOT NULL',
    'ci.clip_id IS NULL'
  ];
  if (options.scope !== 'archive') {
    params.push(env.discoveryMinViews, env.discoveryOtherLanguageMinViews, env.discoveryLookbackHours);
    conditions.push("c.availability_status='available'", `(
      ((lower(replace(c.language,'_','-'))='pt' OR lower(replace(c.language,'_','-')) LIKE 'pt-%'
        OR lower(replace(c.language,'_','-'))='en' OR lower(replace(c.language,'_','-')) LIKE 'en-%') AND c.latest_view_count>=$2)
      OR
      (NOT (lower(replace(c.language,'_','-'))='pt' OR lower(replace(c.language,'_','-')) LIKE 'pt-%'
        OR lower(replace(c.language,'_','-'))='en' OR lower(replace(c.language,'_','-')) LIKE 'en-%') AND c.latest_view_count>=$3)
    )`, "c.created_at>=now()-($4 * interval '1 hour')");
  }
  const add = (sql, value) => { params.push(value); conditions.push(sql.replace('?', `$${params.length}`)); };
  if (options.language) add('c.language=?', options.language);
  if (options.streamer) add('s.id=?', options.streamer);
  if (options.from) add('c.created_at>=?::timestamptz', options.from);
  if (options.to) add('c.created_at<=?::timestamptz', options.to);
  if (options.minAgeHours != null) add("c.created_at<=now()-(? * interval '1 hour')", options.minAgeHours);
  if (options.maxAgeHours != null) add("c.created_at>=now()-(? * interval '1 hour')", options.maxAgeHours);
  if (options.minViews != null) add('c.latest_view_count>=?', options.minViews);
  if (options.favorite) conditions.push('cf.clip_id IS NOT NULL');
  const rows = (await query(`SELECT c.*,s.id streamer_id,s.display_name streamer_name,
      (cf.clip_id IS NOT NULL) favorite
    FROM clips c JOIN streamers s ON s.external_broadcaster_id=c.broadcaster_id
    JOIN clip_accounts ca ON ca.clip_id=c.id AND ca.account_id=$1
    LEFT JOIN clip_favorites cf ON cf.clip_id=c.id AND cf.account_id=$1
    LEFT JOIN clip_ignored ci ON ci.clip_id=c.id AND ci.account_id=$1
    WHERE ${conditions.join(' AND ')} ORDER BY c.created_at DESC LIMIT 5000`, params)).rows;
  const metricMap = await metricsFor(rows.map((r) => r.id));
  const setting = await getSetting('viral_score_weights', { ...DEFAULT_WEIGHTS, version: '1.0' });
  const weights = Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map((key) => [key, setting[key] ?? DEFAULT_WEIGHTS[key]]));
  let scored = scoreCohort(rows.map((row) => ({ ...row, accountId: account.id, createdAt: row.created_at, metrics: metricMap.get(row.id) || [] })), weights);
  if (options.minScore != null) scored = scored.filter((item) => item.viral.score != null && item.viral.score >= options.minScore);
  if (options.confidence) scored = scored.filter((item) => item.viral.confidence === options.confidence);
  const value = {
    trending: (x) => x.analytics.recentVph ?? -Infinity,
    views: (x) => Number(x.latest_view_count ?? -1),
    viral: (x) => x.viral.score ?? -Infinity,
    published: (x) => new Date(x.created_at).getTime(),
    discovered: (x) => new Date(x.first_seen_at).getTime()
  }[options.sort || 'trending'];
  scored.sort((a, b) => {
    if ((options.sort || 'trending') === 'viral' && a.viral.status !== b.viral.status) return a.viral.status === 'observed' ? -1 : b.viral.status === 'observed' ? 1 : 0;
    return value(b) - value(a) || a.external_clip_id.localeCompare(b.external_clip_id);
  });
  const page = Math.max(1, Number(options.page) || 1), limit = Math.min(100, Math.max(1, Number(options.limit) || 24));
  return { account, data: scored.slice((page - 1) * limit, page * limit), pagination: { page, limit, total: scored.length, pages: Math.ceil(scored.length / limit) } };
}

async function listStreamers(accountSlug, scope = 'current') {
  const account = await accountBySlug(accountSlug);
  const params = [account.id];
  const conditions = ["c.game_verification_status='confirmed'", 'c.qualified_at IS NOT NULL', 'ci.clip_id IS NULL'];
  if (scope !== 'archive') {
    params.push(env.discoveryMinViews, env.discoveryOtherLanguageMinViews, env.discoveryLookbackHours);
    conditions.push("c.availability_status='available'", `(
      ((lower(replace(c.language,'_','-'))='pt' OR lower(replace(c.language,'_','-')) LIKE 'pt-%'
        OR lower(replace(c.language,'_','-'))='en' OR lower(replace(c.language,'_','-')) LIKE 'en-%') AND c.latest_view_count>=$2)
      OR
      (NOT (lower(replace(c.language,'_','-'))='pt' OR lower(replace(c.language,'_','-')) LIKE 'pt-%'
        OR lower(replace(c.language,'_','-'))='en' OR lower(replace(c.language,'_','-')) LIKE 'en-%') AND c.latest_view_count>=$3)
    )`, "c.created_at>=now()-($4 * interval '1 hour')");
  }
  return (await query(`SELECT s.id,s.external_broadcaster_id,s.display_name,count(DISTINCT c.id)::int clip_count
    FROM streamers s
    JOIN clips c ON c.broadcaster_id=s.external_broadcaster_id
    JOIN clip_accounts ca ON ca.clip_id=c.id AND ca.account_id=$1
    LEFT JOIN clip_ignored ci ON ci.clip_id=c.id AND ci.account_id=$1
    WHERE ${conditions.join(' AND ')}
    GROUP BY s.id ORDER BY s.display_name`, params)).rows;
}

async function getClip(id) {
  const result = await query(`SELECT c.*,s.display_name streamer_name FROM clips c
    LEFT JOIN streamers s ON s.external_broadcaster_id=c.broadcaster_id WHERE c.id=$1`, [id]);
  if (!result.rowCount) throw new HttpError(404, 'NOT_FOUND', 'Clipe não encontrado');
  return result.rows[0];
}
async function getMetrics(id, page = 1, limit = 100) {
  await getClip(id);
  const offset = (page - 1) * limit;
  const [data, count] = await Promise.all([
    query('SELECT captured_at,view_count,source FROM clip_metrics WHERE clip_id=$1 ORDER BY captured_at DESC LIMIT $2 OFFSET $3', [id, limit, offset]),
    query('SELECT count(*)::int total FROM clip_metrics WHERE clip_id=$1', [id])
  ]);
  return { data: data.rows, pagination: { page, limit, total: count.rows[0].total } };
}
async function setFlag(table, accountSlug, clipId, enabled) {
  if (!['clip_favorites', 'clip_ignored'].includes(table)) throw new Error('Tabela inválida');
  const account = await accountBySlug(accountSlug);
  if (enabled) await query(`INSERT INTO ${table}(account_id,clip_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [account.id, clipId]);
  else await query(`DELETE FROM ${table} WHERE account_id=$1 AND clip_id=$2`, [account.id, clipId]);
}
async function accounts() { return (await query('SELECT * FROM managed_accounts ORDER BY display_name')).rows; }
module.exports = { accountBySlug, listClips, listStreamers, getClip, getMetrics, setFlag, accounts };
