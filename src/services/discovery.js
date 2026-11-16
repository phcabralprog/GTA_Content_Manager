const { getPool, query } = require('../db/pool');
const twitch = require('../integrations/twitch');
const { env } = require('../config/env');
const { getSetting, setSetting } = require('./settings');
const { windowsBetween } = require('../utils/time');

async function fetchWindow({ gameId, start, end, maxPages = env.discoveryMaxPages }) {
  const clips = [];
  let after;
  let pages = 0;
  do {
    const result = await twitch.getClipsPage({ gameId, startedAt: start.toISOString(), endedAt: end.toISOString(), after, first: 100 });
    pages++;
    clips.push(...(result.data || []));
    after = result.pagination?.cursor;
  } while (after && pages < maxPages && clips.length < 1000);
  return { clips, pages, truncated: Boolean(after) };
}

function verificationStatus(clipGameId, targetGameId) {
  if (!targetGameId) return 'unverified';
  return clipGameId === targetGameId ? 'confirmed' : 'mismatch';
}

function shouldInsertDiscoveryMetric(existingLatestViewCount, newViewCount, exists = true) {
  return !exists || Number(existingLatestViewCount) !== Number(newViewCount);
}

function minimumViewsForLanguage(language, primaryMinViews = env.discoveryMinViews, otherLanguageMinViews = env.discoveryOtherLanguageMinViews) {
  const normalized = String(language || '').trim();
  if (!normalized) return null;
  return accountSlugForLanguage(normalized) ? primaryMinViews : otherLanguageMinViews;
}

function accountSlugsForLanguage(language) {
  const primary = accountSlugForLanguage(language);
  if (primary) return [primary];
  return String(language || '').trim() ? ['gta_central', 'gta_todo_momento'] : [];
}

function isEligibleDiscoveryClip(clip, now = new Date(), minViews = env.discoveryMinViews, lookbackHours = env.discoveryLookbackHours, otherLanguageMinViews = env.discoveryOtherLanguageMinViews) {
  const createdAt = new Date(clip.created_at);
  const oldestAllowed = new Date(now.getTime() - lookbackHours * 3600000);
  const requiredViews = minimumViewsForLanguage(clip.language, minViews, otherLanguageMinViews);
  return requiredViews !== null
    && Number(clip.view_count) >= requiredViews
    && Number.isFinite(createdAt.getTime())
    && createdAt >= oldestAllowed
    && createdAt <= now;
}

function accountSlugForLanguage(language) {
  const normalized = String(language || '').trim().toLowerCase().replaceAll('_', '-');
  if (normalized === 'pt' || normalized.startsWith('pt-')) return 'gta_todo_momento';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'gta_central';
  return null;
}

async function persistClip(clip, targetGameId) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(`INSERT INTO streamers(platform,external_broadcaster_id,display_name)
      VALUES('twitch',$1,$2) ON CONFLICT(platform,external_broadcaster_id) DO UPDATE SET
      display_name=COALESCE(NULLIF(EXCLUDED.display_name,''),streamers.display_name),updated_at=now()`,
      [clip.broadcaster_id, clip.broadcaster_name || clip.broadcaster_id]);
    const existing = await client.query("SELECT id,latest_view_count FROM clips WHERE platform='twitch' AND external_clip_id=$1 FOR UPDATE", [clip.id]);
    const verification = verificationStatus(clip.game_id, targetGameId);
    const requiredViews = minimumViewsForLanguage(clip.language);
    const saved = await client.query(`INSERT INTO clips(platform,external_clip_id,broadcaster_id,game_id,title,url,embed_url,thumbnail_url,language,created_at,duration,latest_view_count,last_checked_at,game_verification_status,availability_status,qualified_at,qualified_view_count,qualification_min_views,qualification_lookback_hours)
      VALUES('twitch',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),$12,'available',now(),$11,$13,$14)
      ON CONFLICT(platform,external_clip_id) DO UPDATE SET
      broadcaster_id=EXCLUDED.broadcaster_id,game_id=COALESCE(EXCLUDED.game_id,clips.game_id),title=EXCLUDED.title,url=EXCLUDED.url,
      embed_url=COALESCE(EXCLUDED.embed_url,clips.embed_url),thumbnail_url=COALESCE(EXCLUDED.thumbnail_url,clips.thumbnail_url),
      language=COALESCE(EXCLUDED.language,clips.language),duration=COALESCE(EXCLUDED.duration,clips.duration),
      latest_view_count=EXCLUDED.latest_view_count,last_checked_at=now(),game_verification_status=EXCLUDED.game_verification_status,
      availability_status='available',last_error=NULL,
      qualified_at=COALESCE(clips.qualified_at,EXCLUDED.qualified_at),
      qualified_view_count=COALESCE(clips.qualified_view_count,EXCLUDED.qualified_view_count),
      qualification_min_views=COALESCE(clips.qualification_min_views,EXCLUDED.qualification_min_views),
      qualification_lookback_hours=COALESCE(clips.qualification_lookback_hours,EXCLUDED.qualification_lookback_hours)
      RETURNING id`, [clip.id, clip.broadcaster_id, clip.game_id || null, clip.title || '(sem título)', clip.url, clip.embed_url || null, clip.thumbnail_url || null, clip.language || null, clip.created_at, clip.duration ?? null, clip.view_count, verification, requiredViews, env.discoveryLookbackHours]);
    if (shouldInsertDiscoveryMetric(existing.rows[0]?.latest_view_count, clip.view_count, Boolean(existing.rowCount))) {
      await client.query("INSERT INTO clip_metrics(clip_id,view_count,source) VALUES($1,$2,'twitch_discovery')", [saved.rows[0].id, clip.view_count]);
    }
    const accountSlugs = accountSlugsForLanguage(clip.language);
    await client.query('DELETE FROM clip_accounts WHERE clip_id=$1', [saved.rows[0].id]);
    if (accountSlugs.length) {
      await client.query(`INSERT INTO clip_accounts(account_id,clip_id)
        SELECT id,$1 FROM managed_accounts WHERE slug=ANY($2::text[])
        ON CONFLICT(account_id,clip_id) DO NOTHING`,
      [saved.rows[0].id, accountSlugs]);
    }
    await client.query('COMMIT');
    return saved.rows[0].id;
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}

async function saveCheckpoint(sourceKey, window, count, truncated, error = null) {
  const status = error ? 'failed' : truncated ? 'incomplete' : 'complete';
  await query(`INSERT INTO discovery_checkpoints(source_key,completed_through,status,last_window_start,last_window_end,result_count,truncated,error_summary)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(source_key) DO UPDATE SET
    completed_through=CASE WHEN EXCLUDED.status='complete' THEN EXCLUDED.completed_through ELSE discovery_checkpoints.completed_through END,
    status=EXCLUDED.status,last_window_start=EXCLUDED.last_window_start,last_window_end=EXCLUDED.last_window_end,
    result_count=EXCLUDED.result_count,truncated=EXCLUDED.truncated,error_summary=EXCLUDED.error_summary,updated_at=now()`,
    [sourceKey, error ? null : window.end, status, window.start, window.end, count, truncated, error?.message?.slice(0, 500) || null]);
}

async function resolveGame() {
  let game = await getSetting('gta_game', { id: null, name: 'Grand Theft Auto VI', verified: false });
  if (!game.verified || !game.id) {
    const match = await twitch.findGame(game.name || 'Grand Theft Auto VI');
    game = match ? { id: match.id, name: match.name, verified: true, verifiedAt: new Date().toISOString() }
      : { ...game, id: null, verified: false, diagnostic: 'Categoria exata não encontrada na Twitch', checkedAt: new Date().toISOString() };
    await setSetting('gta_game', game);
  }
  return game;
}

async function processGameSource({ gameId, now }) {
  // A busca global sempre revisita toda a janela móvel. Assim, um clipe que
  // nasceu abaixo do limite ainda pode ser capturado ao ultrapassá-lo.
  const start = new Date(now.getTime() - env.discoveryLookbackHours * 3600000);
  let processed = 0, fetched = 0, windows = 0, truncatedWindows = 0;
  for (const window of windowsBetween(start, now, env.discoveryWindowMinutes)) {
    try {
      const result = await fetchWindow({ gameId, ...window });
      fetched += result.clips.length;
      const eligible = result.clips.filter((clip) => isEligibleDiscoveryClip(clip, now));
      for (const clip of eligible) { await persistClip(clip, gameId); processed++; }
      await saveCheckpoint(gameId, window, eligible.length, result.truncated);
      windows++;
      if (result.truncated) { truncatedWindows++; break; }
    } catch (error) { await saveCheckpoint(gameId, window, 0, false, error); throw error; }
  }
  return { processed, fetched, windows, truncatedWindows };
}

async function runDiscovery() {
  if (!twitch.configured()) throw new Error('TWITCH_CLIENT_ID/TWITCH_CLIENT_SECRET não configurados');
  const now = new Date();
  const game = await resolveGame();
  if (!game.verified || !game.id) throw new Error(game.diagnostic || 'Categoria GTA VI não disponível');
  const result = await processGameSource({ gameId: game.id, now });
  return {
    ...result,
    criteria: { minViews: env.discoveryMinViews, otherLanguageMinViews: env.discoveryOtherLanguageMinViews, lookbackHours: env.discoveryLookbackHours },
    game
  };
}

async function verifyManualGame(id) {
  const result = await twitch.request('games', { id });
  const game = result.data?.[0];
  if (!game) throw new Error('ID de categoria não encontrado na Twitch');
  return setSetting('gta_game', { id: game.id, name: game.name, verified: game.name.toLowerCase() === 'grand theft auto vi', verifiedAt: new Date().toISOString(), manual: true });
}

module.exports = { fetchWindow, verificationStatus, shouldInsertDiscoveryMetric, minimumViewsForLanguage, accountSlugForLanguage, accountSlugsForLanguage, isEligibleDiscoveryClip, persistClip, resolveGame, runDiscovery, verifyManualGame };
