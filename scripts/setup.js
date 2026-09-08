import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT_DIR } from '../src/config.js';

async function ensureEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  try {
    await fs.access(envPath);
    console.log('.env já existe; mantendo o arquivo atual.');
  } catch {
    await fs.copyFile(path.join(ROOT_DIR, '.env.example'), envPath);
    console.log('.env criado a partir de .env.example. Revise DATABASE_URL e as senhas.');
  }
}

function runNode(script) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], { cwd: ROOT_DIR, stdio: 'inherit', env: process.env });
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${script} encerrou com código ${code}`)));
    child.on('error', reject);
  });
}

await ensureEnv();
try {
  await runNode(path.join(ROOT_DIR, 'scripts', 'init-db.js'));
  console.log('Configuração base concluída. Execute npm run sync:properties e depois npm run dev.');
} catch (error) {
  console.error('O .env foi preparado, mas o PostgreSQL ainda não respondeu:', error.message);
  console.error('Inicie o PostgreSQL, revise DATABASE_URL e rode npm run db:init.');
  process.exitCode = 1;
}
