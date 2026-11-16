const { migrate } = require('../src/db/migrate');
const { executeJob } = require('../src/services/jobs');
const { query, closePool } = require('../src/db/pool');
async function main() { await migrate(); const job = (await query("INSERT INTO automation_jobs(job_type,status,trigger_source) VALUES('refresh_metrics','queued','cli') RETURNING id")).rows[0]; await executeJob(job.id, 'refresh_metrics'); }
main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(closePool);
