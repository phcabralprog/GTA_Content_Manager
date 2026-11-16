const { ZodError } = require('zod');
function notFound(req, res) { res.status(404).json({ error: { code: 'NOT_FOUND', message: `Rota não encontrada: ${req.method} ${req.path}` } }); }
function errorHandler(error, req, res, _next) {
  if (error instanceof ZodError) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Dados inválidos', details: error.issues } });
  const status = error.status || 500;
  if (status >= 500) console.error(JSON.stringify({ level: 'error', event: 'request', path: req.path, message: error.message }));
  res.status(status).json({ error: { code: error.code || 'INTERNAL_ERROR', message: status >= 500 ? 'Erro interno do servidor' : error.message, ...(error.details && { details: error.details }) } });
}
module.exports = { notFound, errorHandler };
