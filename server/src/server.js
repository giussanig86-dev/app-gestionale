const { env, assertProductionReady } = require('./config/env');
const { connectDb } = require('./config/db');
const { createApp } = require('./app');
const { startJobs } = require('./jobs');

async function main() {
  if (env.NODE_ENV === 'production') assertProductionReady();
  await connectDb();
  const app = createApp();
  app.listen(env.PORT, () => console.log(`Gestionale NCC in ascolto su :${env.PORT} (A-Cube ${env.ACUBE_ENV})`));
  if (!env.DISABLE_JOBS) startJobs();
}

main().catch((e) => { console.error(e); process.exit(1); });
