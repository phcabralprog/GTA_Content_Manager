const { assertRuntimeConfig, env } = require('./config/env');
const { migrate } = require('./db/migrate');
const { closePool } = require('./db/pool');
const { createApp } = require('./app');
const { startScheduler } = require('./jobs/scheduler');
const { recoverJobs } = require('./services/jobs');

async function main() {
  assertRuntimeConfig();
  await migrate();
  await recoverJobs();
  const app = createApp();
  const server = app.listen(env.port, () => console.log(`GTA Content Manager em ${env.appBaseUrl}`));
  const stopScheduler = startScheduler();
  const shutdown = async (signal) => {
    console.log(`${signal}: encerrando...`); stopScheduler();
    server.close(async () => { await closePool(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
main().catch((error) => { console.error(error.message); process.exit(1); });
