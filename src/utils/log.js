function sanitize(value) {
  if (value instanceof Error) return { name: value.name, message: value.message, status: value.status };
  if (!value || typeof value !== 'object') return value;
  const copy = { ...value };
  for (const key of Object.keys(copy)) if (/token|secret|password|authorization/i.test(key)) copy[key] = '[REDACTED]';
  return copy;
}
function log(level, event, context = {}) {
  console[level === 'error' ? 'error' : 'log'](JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...sanitize(context) }));
}
module.exports = { log };
