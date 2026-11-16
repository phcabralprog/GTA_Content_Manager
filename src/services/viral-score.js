const DEFAULT_WEIGHTS = Object.freeze({ recentGrowth: 45, acceleration: 20, consistency: 15, recency: 10, views: 10 });
const FORMULA_VERSION = '1.0';
const MIN_INTERVAL_HOURS = 5 / 60;

function validateWeights(input) {
  const keys = Object.keys(DEFAULT_WEIGHTS);
  const weights = Object.fromEntries(keys.map((key) => [key, Number(input[key])]));
  if (Object.values(weights).some((n) => !Number.isFinite(n) || n < 0)) throw new Error('Pesos devem ser números não negativos');
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  if (Math.abs(total - 100) > 0.001) throw new Error('A soma dos pesos deve ser 100');
  return weights;
}

function ageBucket(hours) {
  if (hours < 1) return 'lt_1h';
  return '1_5h';
}

function deriveMetrics(createdAt, metrics, now = new Date()) {
  const points = [...metrics]
    .map((m) => ({ capturedAt: new Date(m.capturedAt ?? m.captured_at), viewCount: Number(m.viewCount ?? m.view_count) }))
    .filter((m) => Number.isFinite(m.viewCount) && m.viewCount >= 0 && !Number.isNaN(m.capturedAt.getTime()))
    .sort((a, b) => a.capturedAt - b.capturedAt);
  const last = points.at(-1);
  const measuredAt = last?.capturedAt || now;
  const ageHours = Math.max((measuredAt - new Date(createdAt)) / 3600000, 1 / 60);
  const intervals = [];
  for (let i = 1; i < points.length; i++) {
    const elapsedHours = (points[i].capturedAt - points[i - 1].capturedAt) / 3600000;
    const growth = points[i].viewCount - points[i - 1].viewCount;
    intervals.push({ elapsedHours, growth, rate: elapsedHours >= MIN_INTERVAL_HOURS && growth >= 0 ? growth / elapsedHours : null });
  }
  const validRates = intervals.map((i) => i.rate).filter(Number.isFinite);
  const recent = intervals.at(-1);
  const recentVph = Number.isFinite(recent?.rate) ? recent.rate : null;
  const acceleration = validRates.length >= 2 ? validRates.at(-1) - validRates.at(-2) : null;
  let consistency = null;
  if (validRates.length >= 3) {
    const recentRates = validRates.slice(-3);
    const mean = recentRates.reduce((a, b) => a + b, 0) / recentRates.length;
    const variance = recentRates.reduce((sum, n) => sum + ((n - mean) ** 2), 0) / recentRates.length;
    consistency = mean === 0 ? (variance === 0 ? 1 : 0) : Math.max(0, Math.min(1, 1 - Math.sqrt(variance) / Math.abs(mean)));
  }
  return {
    points: points.length,
    validIntervals: validRates.length,
    ageHours,
    ageBucket: ageBucket(ageHours),
    latestViewCount: last?.viewCount ?? null,
    historicalAvgVph: last ? last.viewCount / ageHours : null,
    absoluteGrowth: recent && recent.growth >= 0 ? recent.growth : null,
    recentVph,
    acceleration,
    consistency,
    recency: Math.exp(-ageHours / 72),
    viewsSignal: last ? Math.log1p(last.viewCount) : null,
    lastMeasuredAt: last?.capturedAt.toISOString() ?? null,
    invalidLatestInterval: Boolean(recent && recent.rate === null)
  };
}

function percentile(value, values) {
  if (!Number.isFinite(value)) return null;
  const clean = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (clean.length < 3) return 50;
  let below = 0, equal = 0;
  for (const n of clean) { if (n < value) below++; else if (n === value) equal++; }
  return 100 * (below + Math.max(0, equal - 1) / 2) / (clean.length - 1);
}

function scoreCohort(items, weightsInput = DEFAULT_WEIGHTS) {
  const weights = validateWeights(weightsInput);
  const derived = items.map((item) => ({ ...item, analytics: deriveMetrics(item.createdAt, item.metrics) }));
  const groups = new Map();
  for (const item of derived) {
    const key = `${item.accountId || 'account'}:${item.analytics.ageBucket}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return derived.map((item) => {
    const cohort = groups.get(`${item.accountId || 'account'}:${item.analytics.ageBucket}`);
    const a = item.analytics;
    if (a.points < 2) return { ...item, viral: { status: 'awaiting_history', score: null, confidence: 'insufficient', sampleSize: cohort.length, formulaVersion: FORMULA_VERSION }, analytics: a };
    const fields = { recentGrowth: 'recentVph', acceleration: 'acceleration', consistency: 'consistency', recency: 'recency', views: 'viewsSignal' };
    const available = Object.entries(fields).filter(([, field]) => Number.isFinite(a[field]));
    const availableWeight = available.reduce((sum, [key]) => sum + weights[key], 0);
    const score = available.reduce((sum, [key, field]) => {
      const values = cohort.map((x) => x.analytics[field]);
      return sum + percentile(a[field], values) * weights[key] / availableWeight;
    }, 0);
    const status = a.validIntervals >= 3 && Number.isFinite(a.acceleration) && Number.isFinite(a.consistency) ? 'observed' : 'provisional';
    const confidence = status === 'observed' && cohort.length >= 5 ? 'high' : a.validIntervals >= 2 ? 'medium' : 'low';
    return { ...item, analytics: a, viral: { status, score: Math.round(score * 10) / 10, confidence, sampleSize: cohort.length, formulaVersion: FORMULA_VERSION } };
  });
}

module.exports = { DEFAULT_WEIGHTS, FORMULA_VERSION, MIN_INTERVAL_HOURS, validateWeights, ageBucket, deriveMetrics, percentile, scoreCohort };
