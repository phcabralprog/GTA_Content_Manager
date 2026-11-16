const crypto = require('node:crypto');
const { HttpError } = require('../utils/http-error');

function requireAuth(req, _res, next) {
  if (!req.session?.userId) return next(new HttpError(401, 'AUTH_REQUIRED', 'Autenticação necessária'));
  next();
}
function ensureCsrf(req) {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  return req.session.csrfToken;
}
function requireCsrf(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const sent = req.get('x-csrf-token');
  const expected = req.session?.csrfToken;
  if (!sent || !expected || sent.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sent), Buffer.from(expected))) {
    return next(new HttpError(403, 'CSRF_INVALID', 'Token CSRF inválido'));
  }
  next();
}
module.exports = { requireAuth, ensureCsrf, requireCsrf };
