const fs = require('node:fs/promises');
const path = require('node:path');
const { getPool } = require('./pool');

async function migrate() {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const dir = path.resolve(process.cwd(), 'migrations');
    const files = (await fs.readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
    const applied = new Set((await client.query('SELECT filename FROM schema_migrations')).rows.map((r) => r.filename));
    for (const filename of files) {
      if (applied.has(filename)) continue;
      await client.query(await fs.readFile(path.join(dir, filename), 'utf8'));
      await client.query('INSERT INTO schema_migrations(filename) VALUES($1)', [filename]);
      console.log(`Migração aplicada: ${filename}`);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

module.exports = { migrate };
