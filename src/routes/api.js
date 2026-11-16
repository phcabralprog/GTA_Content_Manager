const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const { query } = require('../db/pool');
const { requireAuth, ensureCsrf, requireCsrf } = require('../middleware/auth');
const clips = require('../services/clips');
const { dashboard } = require('../services/dashboard');
const { queueJob, listJobs } = require('../services/jobs');
const { getSettings, setSetting } = require('../services/settings');
const { verifyManualGame } = require('../services/discovery');
const { validateWeights } = require('../services/viral-score');
const twitch = require('../integrations/twitch');
const { HttpError } = require('../utils/http-error');

const router = express.Router();
const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const loginLimiter = rateLimit({ windowMs: 15 * 60000, limit: 10, standardHeaders: true, legacyHeaders: false });

router.get('/health', asyncRoute(async (_req, res) => {
  let database = 'ok';
  try { await query('SELECT 1'); } catch { database = 'unavailable'; }
  res.status(database === 'ok' ? 200 : 503).json({ status: database === 'ok' ? 'ok' : 'degraded', database, twitchConfigured: twitch.configured(), timestamp: new Date().toISOString() });
}));

router.post('/auth/login', loginLimiter, asyncRoute(async (req, res) => {
  const body = z.object({ email: z.email(), password: z.string().min(1).max(200) }).parse(req.body);
  const result = await query('SELECT * FROM admin_users WHERE email=$1', [body.email.toLowerCase()]);
  const valid = result.rowCount && await bcrypt.compare(body.password, result.rows[0].password_hash);
  if (!valid) throw new HttpError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos');
  await new Promise((resolve, reject) => req.session.regenerate((e) => e ? reject(e) : resolve()));
  req.session.userId = result.rows[0].id;
  req.session.email = result.rows[0].email;
  res.json({ user: { id: result.rows[0].id, email: result.rows[0].email }, csrfToken: ensureCsrf(req) });
}));

router.get('/auth/me', asyncRoute(async (req, res) => {
  if (!req.session?.userId) return res.status(401).json({ error: { code: 'AUTH_REQUIRED', message: 'Autenticação necessária' } });
  res.json({ user: { id: req.session.userId, email: req.session.email }, csrfToken: ensureCsrf(req) });
}));

router.post('/auth/logout', requireAuth, requireCsrf, (req, res, next) => {
  req.session.destroy((error) => error ? next(error) : res.status(204).end());
});

router.use(requireAuth);
router.use(requireCsrf);

router.get('/accounts', asyncRoute(async (_req, res) => res.json({ data: await clips.accounts() })));
router.get('/dashboard', asyncRoute(async (req, res) => res.json(await dashboard(z.string().min(1).parse(req.query.account)))));

router.get('/streamers', asyncRoute(async (req, res) => {
  const account = z.enum(['gta_central', 'gta_todo_momento']).parse(req.query.account);
  const scope = z.enum(['current', 'archive']).default('current').parse(req.query.scope);
  res.json({ data: await clips.listStreamers(account, scope) });
}));

router.get('/clips', asyncRoute(async (req, res) => {
  const q = z.object({
    account: z.enum(['gta_central', 'gta_todo_momento']), scope: z.enum(['current', 'archive']).default('current'), sort: z.enum(['trending', 'views', 'viral', 'published', 'discovered']).optional(),
    language: z.string().max(20).optional(), streamer: z.uuid().optional(), from: z.union([z.iso.datetime(), z.iso.date()]).optional(), to: z.union([z.iso.datetime(), z.iso.date()]).optional(),
    minAgeHours: z.coerce.number().min(0).optional(), maxAgeHours: z.coerce.number().min(0).optional(),
    minViews: z.coerce.number().int().min(0).optional(), minScore: z.coerce.number().min(0).max(100).optional(),
    confidence: z.enum(['insufficient', 'low', 'medium', 'high']).optional(),
    favorite: z.stringbool().optional(), page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional()
  }).parse(req.query);
  res.json(await clips.listClips(q));
}));
router.get('/clips/:id', asyncRoute(async (req, res) => res.json({ data: await clips.getClip(z.uuid().parse(req.params.id)) })));
router.get('/clips/:id/metrics', asyncRoute(async (req, res) => {
  const q = z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(500).default(100) }).parse(req.query);
  res.json(await clips.getMetrics(z.uuid().parse(req.params.id), q.page, q.limit));
}));
for (const [path, table] of [['favorite', 'clip_favorites'], ['ignore', 'clip_ignored']]) {
  router.post(`/clips/:id/${path}`, asyncRoute(async (req, res) => { const { account } = z.object({ account: z.enum(['gta_central', 'gta_todo_momento']) }).parse(req.body); await clips.setFlag(table, account, z.uuid().parse(req.params.id), true); res.status(204).end(); }));
  router.delete(`/clips/:id/${path}`, asyncRoute(async (req, res) => { const account = z.enum(['gta_central', 'gta_todo_momento']).parse(req.query.account); await clips.setFlag(table, account, z.uuid().parse(req.params.id), false); res.status(204).end(); }));
}
router.post('/jobs/discover', asyncRoute(async (_req, res) => res.status(202).json({ data: await queueJob('discover', 'manual') })));
router.post('/jobs/refresh-metrics', asyncRoute(async (_req, res) => res.status(202).json({ data: await queueJob('refresh_metrics', 'manual') })));
router.get('/jobs', asyncRoute(async (req, res) => res.json({ data: await listJobs(Math.min(100, Number(req.query.limit) || 50)) })));

router.get('/settings', asyncRoute(async (_req, res) => res.json({ data: await getSettings() })));
router.patch('/settings', asyncRoute(async (req, res) => {
  const body = z.object({ viralScoreWeights: z.record(z.string(), z.number()).optional(), gtaGameId: z.string().regex(/^\d+$/).optional() }).parse(req.body);
  const updated = {};
  if (body.viralScoreWeights) {
    const weights = validateWeights(body.viralScoreWeights);
    updated.viralScoreWeights = await setSetting('viral_score_weights', { ...weights, version: '1.0' });
  }
  if (body.gtaGameId) updated.gtaGame = await verifyManualGame(body.gtaGameId);
  res.json({ data: updated });
}));

module.exports = router;
