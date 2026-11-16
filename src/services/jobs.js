const { getPool, query } = require('../db/pool');
const { runDiscovery } = require('./discovery');
const { runMetricRefresh } = require('./metrics');
const { log } = require('../utils/log');

const handlers = { discover: runDiscovery, refresh_metrics: runMetricRefresh };

async function executeJob(id, type) {
  const client = await getPool().connect();
  let locked = false;
  try {
    const lock = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) locked', [`gta_content_manager:${type}`]);
    locked = lock.rows[0].locked;
    if (!locked) {
      await query("UPDATE automation_jobs SET status='skipped',finished_at=now(),error_summary='Outra execução do mesmo job está ativa' WHERE id=$1", [id]);
      return;
    }
    await query("UPDATE automation_jobs SET status='running',started_at=now() WHERE id=$1", [id]);
    const details = await handlers[type]();
    await query("UPDATE automation_jobs SET status='success',finished_at=now(),processed_count=$2,details=$3::jsonb WHERE id=$1", [id, details.processed || 0, JSON.stringify(details)]);
    log('info', 'job_success', { id, type, processed: details.processed || 0 });
  } catch (error) {
    await query("UPDATE automation_jobs SET status='failed',finished_at=now(),error_summary=$2 WHERE id=$1", [id, error.message.slice(0, 1000)]).catch(() => {});
    log('error', 'job_failed', { id, type, error });
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock(hashtext($1))', [`gta_content_manager:${type}`]).catch(() => {});
    client.release();
  }
}

async function queueJob(type, triggerSource = 'manual') {
  if (!handlers[type]) throw new Error('Tipo de job inválido');
  const result = await query('INSERT INTO automation_jobs(job_type,status,trigger_source) VALUES($1,\'queued\',$2) RETURNING *', [type, triggerSource]);
  setImmediate(() => executeJob(result.rows[0].id, type));
  return result.rows[0];
}
async function listJobs(limit = 50) { return (await query('SELECT * FROM automation_jobs ORDER BY created_at DESC LIMIT $1', [limit])).rows; }
async function recoverJobs() {
  await query("UPDATE automation_jobs SET status='failed',finished_at=now(),error_summary='Processo reiniciado antes da conclusão' WHERE status IN ('queued','running')");
}
module.exports = { queueJob, executeJob, listJobs, recoverJobs };
