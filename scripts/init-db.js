import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from '../src/config.js';
import { pool } from '../src/db/pool.js';

try {
  const sql = await fs.readFile(path.join(ROOT_DIR, 'src', 'db', 'schema.sql'), 'utf8');
  await pool.query(sql);
  console.log('Banco inicializado com sucesso.');
} catch (error) {
  console.error('Falha ao inicializar o banco:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
