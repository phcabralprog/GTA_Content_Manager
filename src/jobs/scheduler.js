const cron = require('node-cron');
const { env } = require('../config/env');
const { queueJob } = require('../services/jobs');

function expression(minutes) {
  if (minutes <= 59) return `*/${minutes} * * * *`;
  const hours = Math.max(1, Math.min(23, Math.round(minutes / 60)));
  return `0 */${hours} * * *`;
}
function startScheduler() {
  const tasks = [
    cron.schedule(expression(env.discoveryIntervalMinutes), () => queueJob('discover', 'cron').catch(console.error)),
    cron.schedule(expression(env.metricPollIntervalMinutes), () => queueJob('refresh_metrics', 'cron').catch(console.error))
  ];
  return () => tasks.forEach((task) => task.stop());
}
module.exports = { expression, startScheduler };
