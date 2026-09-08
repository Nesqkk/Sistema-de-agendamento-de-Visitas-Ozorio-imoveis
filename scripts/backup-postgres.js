import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT_DIR, config } from '../src/config.js';

const backupDir = path.join(ROOT_DIR, 'backups');
await fs.mkdir(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const output = path.join(backupDir, `agendamento-${stamp}.dump`);

const child = spawn('pg_dump', ['--format=custom', '--file', output, config.databaseUrl], {
  cwd: ROOT_DIR,
  stdio: 'inherit'
});

child.on('error', (error) => {
  console.error('Não foi possível iniciar pg_dump. Verifique se o PostgreSQL está no PATH:', error.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  if (code === 0) console.log(`Backup criado em ${output}`);
  else process.exitCode = code || 1;
});
