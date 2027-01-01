import Holidays from 'date-holidays';
import { DateTime } from 'luxon';
import { config } from '../config.js';
import { localNow, minutesToTime, parseLocalDate, timeToMinutes } from '../utils/time.js';
import { requiredTransitionMinutes } from './logisticsService.js';

const holidays = new Holidays('BR', 'PR');

export const scheduleRules = Object.freeze({
  weekdaysOnly: true,
  morning: { start: '08:40', end: '11:50' },
  lunch: { start: '12:00', end: '13:00' },
  afternoon: { start: '13:10', end: '16:30' },
  standardDurationMinutes: 60,
  lateSlots: {
    '16:00': 30,
    '16:30': 30
  },
  stepMinutes: 10
});

export function durationForStart(startTime) {
  return scheduleRules.lateSlots[startTime] || scheduleRules.standardDurationMinutes;
}

export function isBusinessDay(dateIso) {
  const date = parseLocalDate(dateIso);
  if (!date.isValid) return false;
  if (date.weekday > 5) return false;
  if (holidays.isHoliday(date.toJSDate())) return false;
  return true;
}

export function isPastDate(dateIso) {
  const date = parseLocalDate(dateIso);
  return date < localNow().startOf('day');
}

export function bookingWindow() {
  const today = localNow().startOf('day');
  return { min: today.toISODate(), max: today.plus({ days: 14 }).toISODate() };
}

export function isWithinBookingWindow(dateIso) {
  if (typeof dateIso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return false;
  const { min, max } = bookingWindow();
  return dateIso >= min && dateIso <= max && parseLocalDate(dateIso).isValid;
}

function rangeCandidates(start, end, step, duration) {
  const starts = [];
  const startMin = timeToMinutes(start);
  const endMin = timeToMinutes(end);
  for (let cursor = startMin; cursor + duration <= endMin; cursor += step) {
    starts.push(minutesToTime(cursor));
  }
  return starts;
}

export function baseCandidateSlots(dateIso) {
  if (!isBusinessDay(dateIso) || isPastDate(dateIso)) return [];

  const morning = rangeCandidates(
    scheduleRules.morning.start,
    scheduleRules.morning.end,
    scheduleRules.stepMinutes,
    scheduleRules.standardDurationMinutes
  );

  const afternoon = rangeCandidates(
    scheduleRules.afternoon.start,
    scheduleRules.afternoon.end,
    scheduleRules.stepMinutes,
    scheduleRules.standardDurationMinutes
  ).filter((time) => time !== '16:00' && time !== '16:30');

  const all = [...morning, ...afternoon, '16:00', '16:30'];
  const now = localNow();
  const date = parseLocalDate(dateIso);

  return all.filter((startTime) => {
    if (!date.hasSame(now, 'day')) return true;
    const dt = DateTime.fromISO(`${dateIso}T${startTime}`, { zone: config.timezone });
    return dt > now.plus({ minutes: 10 });
  });
}

function overlaps(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

function rowToMinutes(row) {
  return {
    ...row,
    startMinute: timeToMinutes(row.start_time),
    endMinute: timeToMinutes(row.end_time)
  };
}

export function slotFitsRoute({ slotStart, slotDuration, property, appointments = [] }) {
  const slotStartMinute = timeToMinutes(slotStart);
  const slotEndMinute = slotStartMinute + slotDuration;
  const rows = appointments.filter((a) => a.status !== 'cancelled').map(rowToMinutes).sort((a, b) => a.startMinute - b.startMinute);

  for (const appointment of rows) {
    if (overlaps(slotStartMinute, slotEndMinute, appointment.startMinute, appointment.endMinute)) {
      return false;
    }
  }

  const previous = [...rows].reverse().find((a) => a.endMinute <= slotStartMinute);
  if (previous?.property) {
    const needed = requiredTransitionMinutes(previous.property, property);
    if (slotStartMinute - previous.endMinute < needed) return false;
  }

  const next = rows.find((a) => a.startMinute >= slotEndMinute);
  if (next?.property) {
    const needed = requiredTransitionMinutes(property, next.property);
    if (next.startMinute - slotEndMinute < needed) return false;
  }

  return true;
}

export function availableSlots({ dateIso, property, propertyAppointments = [], attendantAppointments = [], includeUnavailable = false }) {
  const activePropertyAppointments = propertyAppointments
    .filter((a) => ['pending', 'confirmed', 'scheduled', 'rescheduled'].includes(a.status))
    .map(rowToMinutes);
  const candidates = baseCandidateSlots(dateIso).map((start) => ({ start, durationMinutes: durationForStart(start) }));

  return candidates.map(({ start, durationMinutes }) => {
    const slotStart = timeToMinutes(start);
    const slotEnd = slotStart + durationMinutes;
    const propertyConflict = activePropertyAppointments.some((a) => overlaps(slotStart, slotEnd, a.startMinute, a.endMinute));
    const routeConflict = !propertyConflict && !slotFitsRoute({
      slotStart: start,
      slotDuration: durationMinutes,
      property,
      appointments: attendantAppointments
    });
    const available = !propertyConflict && !routeConflict;
    return {
      start,
      end: minutesToTime(slotEnd),
      durationMinutes,
      available,
      reason: propertyConflict ? 'reserved' : routeConflict ? 'conflict' : null
    };
  }).filter((slot) => includeUnavailable || slot.available);
}
