const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const session = require('express-session');
const pgSession = require('connect-pg-simple')(session);
const { getPool } = require('./db/pool');
const { env } = require('./config/env');
const api = require('./routes/api');
const { notFound, errorHandler } = require('./middleware/error');

function createApp() {
  const app = express();
  if (env.trustProxy) app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'https:', 'data:'], frameSrc: ['https://clips.twitch.tv', 'https://player.twitch.tv'], connectSrc: ["'self'"] } } }));
  app.use(express.json({ limit: '100kb' }));
  app.use(rateLimit({ windowMs: 60000, limit: 300, standardHeaders: true, legacyHeaders: false }));
  app.use(session({
    store: new pgSession({ pool: getPool(), tableName: 'user_sessions', createTableIfMissing: false }),
    secret: env.sessionSecret, name: 'gcm.sid', resave: false, saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: env.nodeEnv === 'production', maxAge: env.sessionMaxAgeHours * 3600000 }
  }));
  app.use('/api', api);
  app.use('/api', notFound);
  app.use(express.static(path.resolve(process.cwd(), 'public'), { extensions: ['html'] }));
  app.get('*splat', (_req, res) => res.sendFile(path.resolve(process.cwd(), 'public/index.html')));
  app.use(errorHandler);
  return app;
}
module.exports = { createApp };
