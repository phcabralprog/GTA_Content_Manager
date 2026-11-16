const { migrate } = require('../src/db/migrate');
const { closePool } = require('../src/db/pool');
migrate().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(closePool);
