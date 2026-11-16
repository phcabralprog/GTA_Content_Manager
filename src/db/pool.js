const { Pool } = require('pg');
const { env } = require('../config/env');

let pool;
function getPool() {
  if (!pool) {
    if (!env.databaseUrl) throw new Error('DATABASE_URL não configurada');
    pool = new Pool({
      connectionString: env.databaseUrl,
      ssl: env.databaseSsl ? { rejectUnauthorized: false } : false,
      max: 10,
      idleTimeoutMillis: 30000
    });
    pool.on('error', (error) => console.error(JSON.stringify({ level: 'error', event: 'pg_pool', message: error.message })));
  }
  return pool;
}

async function query(text, params) { return getPool().query(text, params); }
async function closePool() { if (pool) { await pool.end(); pool = undefined; } }
module.exports = { getPool, query, closePool };
