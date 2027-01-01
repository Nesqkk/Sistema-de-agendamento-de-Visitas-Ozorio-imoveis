import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import path from 'node:path';
import { config, ROOT_DIR } from './config.js';
import { pool } from './db/pool.js';
import { publicRouter } from './routes/public.js';
import { apiRouter } from './routes/api.js';
import { adminRouter } from './routes/admin.js';
import { log } from './utils/logger.js';

const app = express();
const PgSession = connectPgSimple(session);

app.set('view engine', 'ejs');
app.set('views', path.join(ROOT_DIR, 'src', 'views'));
app.disable('x-powered-by');

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(ROOT_DIR, 'src', 'public')));

app.use(session({
  store: new PgSession({ pool, createTableIfMissing: true }),
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.env === 'production',
    maxAge: 8 * 60 * 60 * 1000
  }
}));

app.use('/api', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }), apiRouter);
app.use('/painel', rateLimit({ windowMs: 15 * 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }), adminRouter);
app.use(publicRouter);

app.use((req, res) => res.status(404).render('not-found'));
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  console.error(error);
  void log('error', 'Erro não tratado no servidor', { message: error.message, stack: error.stack });
  res.status(500).render('error', { message: config.env === 'development' ? error.message : 'Erro interno do servidor.' });
});

app.listen(config.port, '0.0.0.0', () => {
  console.log(`Agendamento Ozorio: ${config.baseUrl}`);
  void log('info', 'Servidor iniciado', { baseUrl: config.baseUrl, port: config.port });
  console.log(`Painel: ${config.baseUrl}/painel/login`);
});
