import fs from 'node:fs';
import { google } from 'googleapis';
import { DateTime } from 'luxon';
import { config } from '../config.js';

function escapeIcs(value = '') {
  return String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

export function buildIcs(appointment) {
  const start = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.start_time).slice(0, 5)}`, { zone: config.timezone });
  const end = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.end_time).slice(0, 5)}`, { zone: config.timezone });
  const stamp = DateTime.utc();
  const location = appointment.address || appointment.neighborhood || 'Araucária - PR';

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Manoel Ozorio Imoveis//Agendamento//PT-BR',
    'BEGIN:VEVENT',
    `UID:${appointment.public_token}@manoelozorioimoveis.com.br`,
    `DTSTAMP:${stamp.toFormat("yyyyLLdd'T'HHmmss'Z'")}`,
    `DTSTART:${start.toUTC().toFormat("yyyyLLdd'T'HHmmss'Z'")}`,
    `DTEND:${end.toUTC().toFormat("yyyyLLdd'T'HHmmss'Z'")}`,
    `SUMMARY:${escapeIcs(`Visita - Imóvel ${appointment.code}`)}`,
    `DESCRIPTION:${escapeIcs(appointment.title)}`,
    `LOCATION:${escapeIcs(location)}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
}

export function googleCalendarLink(appointment) {
  const start = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.start_time).slice(0, 5)}`, { zone: config.timezone }).toUTC();
  const end = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.end_time).slice(0, 5)}`, { zone: config.timezone }).toUTC();
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Visita - Imóvel ${appointment.code}`,
    dates: `${start.toFormat("yyyyLLdd'T'HHmmss'Z'")}/${end.toFormat("yyyyLLdd'T'HHmmss'Z'")}`,
    details: appointment.title || '',
    location: appointment.address || appointment.neighborhood || 'Araucária - PR'
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export async function addToInternalCalendar(appointment) {
  if (!config.google.attendantCalendarId || !fs.existsSync(config.google.serviceAccountFile)) {
    return { skipped: true };
  }

  const auth = new google.auth.GoogleAuth({
    keyFile: config.google.serviceAccountFile,
    scopes: ['https://www.googleapis.com/auth/calendar']
  });
  const calendar = google.calendar({ version: 'v3', auth });
  const start = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.start_time).slice(0, 5)}`, { zone: config.timezone });
  const end = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.end_time).slice(0, 5)}`, { zone: config.timezone });

  const response = await calendar.events.insert({
    calendarId: config.google.attendantCalendarId,
    requestBody: {
      summary: `Visita ${appointment.property.code} - ${appointment.client_name}`,
      description: `Agendamento ${appointment.public_token}`,
      location: appointment.property.address || appointment.property.neighborhood || '',
      start: { dateTime: start.toISO(), timeZone: config.timezone },
      end: { dateTime: end.toISO(), timeZone: config.timezone }
    }
  });
  return response.data;
}

export async function createClientOAuthUrl(appointmentToken) {
  if (!fs.existsSync(config.google.oauthClientFile)) throw new Error('Credencial OAuth do Google não configurada.');
  const credentials = JSON.parse(fs.readFileSync(config.google.oauthClientFile, 'utf8'));
  const data = credentials.web || credentials.installed;
  const redirectUri = `${config.baseUrl}/google/callback`;
  const oauth2 = new google.auth.OAuth2(data.client_id, data.client_secret, redirectUri);
  return oauth2.generateAuthUrl({
    access_type: 'offline',
    scope: ['https://www.googleapis.com/auth/calendar.events'],
    state: appointmentToken,
    prompt: 'consent'
  });
}

export async function addToClientCalendar({ appointment, code }) {
  if (!fs.existsSync(config.google.oauthClientFile)) throw new Error('Credencial OAuth do Google não configurada.');
  const credentials = JSON.parse(fs.readFileSync(config.google.oauthClientFile, 'utf8'));
  const data = credentials.web || credentials.installed;
  const oauth2 = new google.auth.OAuth2(data.client_id, data.client_secret, `${config.baseUrl}/google/callback`);
  const { tokens } = await oauth2.getToken(code);
  oauth2.setCredentials(tokens);

  const calendar = google.calendar({ version: 'v3', auth: oauth2 });
  const start = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.start_time).slice(0, 5)}`, { zone: config.timezone });
  const end = DateTime.fromISO(`${appointment.visit_date}T${String(appointment.end_time).slice(0, 5)}`, { zone: config.timezone });
  return calendar.events.insert({
    calendarId: 'primary',
    requestBody: {
      summary: `Visita - Imóvel ${appointment.code}`,
      description: appointment.title || '',
      location: appointment.address || appointment.neighborhood || 'Araucária - PR',
      start: { dateTime: start.toISO(), timeZone: config.timezone },
      end: { dateTime: end.toISO(), timeZone: config.timezone }
    }
  });
}
