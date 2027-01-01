import pg from 'pg';
import { config } from '../config.js';

const { Pool } = pg;

// DATE é um dia civil. Mantê-lo como AAAA-MM-DD evita conversões de fuso no painel e na agenda.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : false
});

pool.on('error', (error) => {
  console.error('[postgres] erro inesperado:', error);
});
