const { query } = require('../db/pool');

async function getSetting(key, fallback = null) {
  const result = await query('SELECT value FROM system_settings WHERE key=$1', [key]);
  return result.rows[0]?.value ?? fallback;
}
async function getSettings() {
  const result = await query('SELECT key,value,updated_at FROM system_settings ORDER BY key');
  return Object.fromEntries(result.rows.map((row) => [row.key, { value: row.value, updatedAt: row.updated_at }]));
}
async function setSetting(key, value) {
  const result = await query(`INSERT INTO system_settings(key,value) VALUES($1,$2::jsonb)
    ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now() RETURNING key,value,updated_at`, [key, JSON.stringify(value)]);
  return result.rows[0];
}
module.exports = { getSetting, getSettings, setSetting };
