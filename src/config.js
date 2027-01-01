import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

function asBoolean(value, fallback = false) {
  if (value == null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function asNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: asNumber(process.env.PORT, 5000),
  baseUrl: process.env.APP_BASE_URL || 'http://127.0.0.1:5000',
  timezone: process.env.APP_TIMEZONE || 'America/Sao_Paulo',
  sessionSecret: process.env.SESSION_SECRET || 'dev-change-me',
  databaseUrl: process.env.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/agendamento_visitas',
  databaseSsl: asBoolean(process.env.DATABASE_SSL, false),
  adminEmail: process.env.ADMIN_EMAIL || 'admin@exemplo.com',
  adminPassword: process.env.ADMIN_PASSWORD || 'troque-esta-senha',
  mail: {
    enabled: asBoolean(process.env.MAIL_ENABLED, false),
    host: process.env.MAIL_HOST || 'smtp.gmail.com',
    port: asNumber(process.env.MAIL_PORT, 587),
    useTls: asBoolean(process.env.MAIL_USE_TLS, true),
    username: process.env.MAIL_USERNAME || '',
    password: process.env.MAIL_PASSWORD || '',
    from: process.env.MAIL_FROM || 'Ozorio Imoveis <no-reply@exemplo.com>'
  },
  google: {
    oauthClientFile: path.resolve(ROOT_DIR, process.env.GOOGLE_OAUTH_CLIENT_FILE || 'credentials/google-oauth-client.json'),
    serviceAccountFile: path.resolve(ROOT_DIR, process.env.GOOGLE_SERVICE_ACCOUNT_FILE || 'credentials/google-service-account.json'),
    attendantCalendarId: process.env.ATTENDANT_CALENDAR_ID || ''
  },
  propertySourceUrl: process.env.PROPERTY_SOURCE_URL || 'https://www.manoelozorioimoveis.com.br/buscar?availability=rent&order=neighborhood&search_type=properties_map',
  propertySyncMaxPages: asNumber(process.env.PROPERTY_SYNC_MAX_PAGES, 10),
  office: {
    address: process.env.OFFICE_ADDRESS || 'Rua Miguel Bertolino Pizatto, 1140 – Bairro Iguaçu, Araucária - PR, CEP 83701-050',
    whatsappPhone: process.env.OFFICE_WHATSAPP_PHONE || '',
    lat: asNumber(process.env.OFFICE_LAT, -25.5859),
    lng: asNumber(process.env.OFFICE_LNG, -49.4047)
  },
  logistics: {
    defaultTravelMinutes: asNumber(process.env.DEFAULT_TRAVEL_MINUTES, 15),
    keyHandoffMinutes: asNumber(process.env.KEY_HANDOFF_MINUTES, 10)
  }
};
