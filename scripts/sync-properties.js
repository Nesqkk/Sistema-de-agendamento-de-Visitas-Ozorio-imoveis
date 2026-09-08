import { syncProperties } from '../src/services/scraperService.js';
import { pool } from '../src/db/pool.js';

try {
  const result = await syncProperties();
  console.log(`Sincronização concluída: ${result.count} imóveis ativos encontrados.`);
} catch (error) {
  console.error('Falha na sincronização:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
