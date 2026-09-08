import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT_DIR } from '../config.js';

const logDir = path.join(ROOT_DIR, 'logs');

async function cleanup() {
  try {
    const files = await fs.readdir(logDir);
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    await Promise.all(files.filter((f) => f.endsWith('.log')).map(async (file) => {
      const full = path.join(logDir, file);
      const stat = await fs.stat(full);
      if (stat.mtimeMs < cutoff) await fs.unlink(full);
    }));
  } catch {}
}

export async function log(level, message, extra = null) {
  await fs.mkdir(logDir, { recursive: true });
  const now = new Date();
  const filename = `app-${now.toISOString().slice(0, 10)}.log`;
  const line = JSON.stringify({ at: now.toISOString(), level, message, extra }) + '\n';
  await fs.appendFile(path.join(logDir, filename), line, 'utf8');
}

cleanup();
