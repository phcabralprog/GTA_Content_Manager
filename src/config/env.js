const path = require('node:path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

function integer(name, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const value = process.env[name] == null ? fallback : Number(process.env[name]);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} deve ser um inteiro entre ${min} e ${max}`);
  }
  return value;
}

function bool(name, fallback = false) {
  if (process.env[name] == null) return fallback;
  return ['1', 'true', 'yes'].includes(process.env[name].toLowerCase());
}

const env = Object.freeze({
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  databaseSsl: bool('DATABASE_SSL'),
  twitchClientId: process.env.TWITCH_CLIENT_ID || '',
  twitchClientSecret: process.env.TWITCH_CLIENT_SECRET || '',
  port: integer('PORT', 3000, 1, 65535),
  appBaseUrl: process.env.APP_BASE_URL || 'http://localhost:3000',
  discoveryIntervalMinutes: integer('DISCOVERY_INTERVAL_MINUTES', 60, 1, 1440),
  discoveryLookbackHours: integer('DISCOVERY_LOOKBACK_HOURS', 5, 1, 168),
  discoveryMinViews: integer('DISCOVERY_MIN_VIEWS', 10000, 0, 1000000000),
  discoveryOtherLanguageMinViews: integer('DISCOVERY_OTHER_LANGUAGE_MIN_VIEWS', 30000, 0, 1000000000),
  discoveryTopCategoryCount: integer('DISCOVERY_TOP_CATEGORY_COUNT', 5, 1, 100),
  discoveryClipsPerCategory: integer('DISCOVERY_CLIPS_PER_CATEGORY', 3, 1, 100),
  metricPollIntervalMinutes: integer('METRIC_POLL_INTERVAL_MINUTES', 10, 1, 1440),
  maxActiveClips: integer('MAX_ACTIVE_CLIPS', 2000, 1, 100000),
  metricRetentionDays: integer('METRIC_RETENTION_DAYS', 90, 7, 3650),
  twitchTimeoutMs: integer('TWITCH_TIMEOUT_MS', 10000, 1000, 60000),
  twitchMaxRetries: integer('TWITCH_MAX_RETRIES', 3, 0, 8),
  sessionSecret: process.env.SESSION_SECRET || '',
  sessionMaxAgeHours: integer('SESSION_MAX_AGE_HOURS', 12, 1, 168),
  trustProxy: bool('TRUST_PROXY')
});

function assertRuntimeConfig() {
  const missing = [];
  if (!env.databaseUrl) missing.push('DATABASE_URL');
  if (!env.sessionSecret || env.sessionSecret.length < 32) missing.push('SESSION_SECRET (mínimo 32 caracteres)');
  if (missing.length) throw new Error(`Configuração ausente/inválida: ${missing.join(', ')}`);
}

module.exports = { env, assertRuntimeConfig };
