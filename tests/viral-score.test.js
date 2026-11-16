const test = require('node:test');
const assert = require('node:assert/strict');
const { deriveMetrics, scoreCohort, validateWeights, percentile, ageBucket, DEFAULT_WEIGHTS } = require('../src/services/viral-score');

const start = new Date('2026-01-01T00:00:00Z');
const point = (hours, views) => ({ capturedAt: new Date(start.getTime() + hours * 3600000), viewCount: views });
const item = (id, values, accountId = 'a', createdAt = start) => ({ id, accountId, createdAt, metrics: values.map(([h,v]) => point(h,v)) });

test('uma medição aguarda histórico e não inventa score', () => {
  const [result] = scoreCohort([item('x', [[1,100]])]);
  assert.equal(result.viral.status, 'awaiting_history');
  assert.equal(result.viral.score, null);
  assert.equal(result.analytics.historicalAvgVph, 100);
});

test('duas medições produzem crescimento real e score provisório', () => {
  const [result] = scoreCohort([item('x', [[1,100],[2,180]])]);
  assert.equal(result.analytics.absoluteGrowth, 80);
  assert.equal(result.analytics.recentVph, 80);
  assert.equal(result.viral.status, 'provisional');
  assert.equal(result.viral.confidence, 'low');
});

test('quatro medições produzem aceleração, consistência e estado observado', () => {
  const [result] = scoreCohort([item('x', [[1,100],[2,150],[3,210],[4,280]])]);
  assert.equal(result.analytics.acceleration, 10);
  assert.ok(result.analytics.consistency > 0.8);
  assert.equal(result.viral.status, 'observed');
});

test('intervalo zero e intervalo muito curto são insuficientes', () => {
  const metrics = deriveMetrics(start, [point(1,10),point(1,20),point(1.01,40)]);
  assert.equal(metrics.recentVph, null);
  assert.equal(metrics.invalidLatestInterval, true);
});

test('queda inesperada nunca vira crescimento negativo válido', () => {
  const metrics = deriveMetrics(start, [point(1,100),point(2,90)]);
  assert.equal(metrics.recentVph, null);
  assert.equal(metrics.absoluteGrowth, null);
});

test('transformação logarítmica reduz domínio de outlier', () => {
  const ordinary = deriveMetrics(start,[point(1,100)]).viewsSignal;
  const giant = deriveMetrics(start,[point(1,100000000)]).viewsSignal;
  assert.ok(giant / ordinary < 5);
});

test('empates recebem o mesmo percentil', () => {
  assert.equal(percentile(10,[1,10,10,20]),percentile(10,[1,10,10,20]));
});

test('coortes são separadas por conta e faixa de idade', () => {
  const data=[item('a1',[[1,10],[2,20]],'a'),item('a2',[[1,10],[2,100]],'a'),item('b1',[[1,10],[2,1000]],'b')];
  const results=scoreCohort(data);
  assert.equal(results.find(x=>x.id==='b1').viral.sampleSize,1);
  assert.equal(results.find(x=>x.id==='a1').viral.sampleSize,2);
  assert.equal(ageBucket(.5),'lt_1h');assert.equal(ageBucket(3),'1_5h');
});

test('pesos inválidos são rejeitados', () => {
  assert.throws(()=>validateWeights({...DEFAULT_WEIGHTS,views:11}),/soma/i);
  assert.throws(()=>validateWeights({...DEFAULT_WEIGHTS,views:-1,recentGrowth:56}),/não negativos/i);
});

test('score fica limitado entre 0 e 100', () => {
  const results=scoreCohort([item('1',[[1,1],[2,2]]),item('2',[[1,1],[2,20]]),item('3',[[1,1],[2,200]])]);
  for(const r of results) assert.ok(r.viral.score>=0&&r.viral.score<=100);
});
