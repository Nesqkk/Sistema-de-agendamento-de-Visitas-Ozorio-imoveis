import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else files.push(full);
  }
  return files;
}

const allFiles = await walk(ROOT_DIR);
const jsFiles = allFiles.filter((file) => file.endsWith('.js'));
const forbidden = allFiles.filter((file) => /\.(ts|tsx)$/.test(file));
if (forbidden.length) {
  console.error('Arquivos TypeScript encontrados:', forbidden);
  process.exit(1);
}

for (const file of jsFiles) {
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--check', file], { stdio: 'pipe' });
    let error = '';
    child.stderr.on('data', (chunk) => { error += chunk; });
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${file}\n${error}`)));
  });
}
console.log(`OK: ${jsFiles.length} arquivos JavaScript verificados; nenhum TypeScript encontrado.`);
