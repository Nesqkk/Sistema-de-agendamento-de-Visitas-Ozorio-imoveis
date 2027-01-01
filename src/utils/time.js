import { DateTime } from 'luxon';
import { config } from '../config.js';

export function localNow() {
  return DateTime.now().setZone(config.timezone);
}

export function parseLocalDate(dateIso) {
  return DateTime.fromISO(dateIso, { zone: config.timezone }).startOf('day');
}

export function timeToMinutes(time) {
  const [hour, minute] = String(time).slice(0, 5).split(':').map(Number);
  return hour * 60 + minute;
}

export function minutesToTime(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function combineLocal(dateIso, time) {
  return DateTime.fromISO(`${dateIso}T${String(time).slice(0, 5)}`, { zone: config.timezone });
}

export function formatVisitDate(dateIso) {
  return parseLocalDate(dateIso).toFormat('dd/LL/yyyy');
}
