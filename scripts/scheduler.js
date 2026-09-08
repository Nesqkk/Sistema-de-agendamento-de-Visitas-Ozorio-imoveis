import cron from 'node-cron';
import { syncProperties } from '../src/services/scraperService.js';
import { config } from '../src/config.js';
import { log } from '../src/utils/logger.js';

console.log(`Agendador ativo no fuso ${config.timezone}. Sincronização diária às 03:00.`);
cron.schedule('0 3 * * *', async () => {
  try {
    const result = await syncProperties();
    console.log(`[scheduler] ${new Date().toISOString()} - ${result.count} imóveis sincronizados.`);
    await log('info', 'Sincronização automática concluída', { count: result.count });
  } catch (error) {
    console.error('[scheduler] falha:', error.message);
    await log('error', 'Falha na sincronização automática', { message: error.message });
  }
}, { timezone: config.timezone });
