import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { availableSlots, durationForStart, isBusinessDay, isPastDate } from './scheduleService.js';
import { getPropertyById } from './propertyService.js';
import { minutesToTime, timeToMinutes } from '../utils/time.js';

export async function resolveAttendant(refSlug) {
  const slug = String(refSlug || 'atendimento').trim().toLowerCase();
  const result = await pool.query('SELECT * FROM attendants WHERE slug = $1 AND active = TRUE', [slug]);
  if (result.rows[0]) return result.rows[0];
  const fallback = await pool.query("SELECT * FROM attendants WHERE slug = 'atendimento' AND active = TRUE LIMIT 1");
  return fallback.rows[0] || null;
}

export async function loadDayAppointments(dateIso, propertyId, attendantId) {
  const [propertyRows, attendantRows] = await Promise.all([
    pool.query(
      `SELECT a.*, p.code AS property_code, p.title AS property_title, p.neighborhood, p.latitude, p.longitude, p.extra_transition_minutes
       FROM appointments a JOIN properties p ON p.id = a.property_id
       WHERE a.visit_date = $1 AND a.property_id = $2 AND a.status IN ('confirmed','scheduled','rescheduled')`,
      [dateIso, propertyId]
    ),
    attendantId
      ? pool.query(
          `SELECT a.*, p.code AS property_code, p.title AS property_title, p.neighborhood, p.latitude, p.longitude, p.extra_transition_minutes
           FROM appointments a JOIN properties p ON p.id = a.property_id
           WHERE a.visit_date = $1 AND a.attendant_id = $2 AND a.status IN ('confirmed','scheduled','rescheduled')`,
          [dateIso, attendantId]
        )
      : Promise.resolve({ rows: [] })
  ]);

  const attachProperty = (row) => ({
    ...row,
    property: {
      id: row.property_id,
      code: row.property_code,
      title: row.property_title,
      neighborhood: row.neighborhood,
      latitude: row.latitude,
      longitude: row.longitude,
      extra_transition_minutes: row.extra_transition_minutes
    }
  });

  return {
    propertyAppointments: propertyRows.rows.map(attachProperty),
    attendantAppointments: attendantRows.rows.map(attachProperty)
  };
}

export async function getAvailability({ dateIso, propertyId, refSlug, excludeToken = '' }) {
  const property = await getPropertyById(propertyId);
  if (!property) throw new Error('Imóvel não encontrado.');
  const attendant = await resolveAttendant(refSlug);
  const day = await loadDayAppointments(dateIso, property.id, attendant?.id);
  if (excludeToken) {
    day.propertyAppointments = day.propertyAppointments.filter((a) => String(a.public_token) !== String(excludeToken));
    day.attendantAppointments = day.attendantAppointments.filter((a) => String(a.public_token) !== String(excludeToken));
  }
  return availableSlots({
    dateIso,
    property,
    propertyAppointments: day.propertyAppointments,
    attendantAppointments: day.attendantAppointments
  });
}

export async function createAppointment(input) {
  const {
    propertyId,
    refSlug = 'atendimento',
    clientName,
    clientEmail = '',
    clientPhone = '',
    dateIso,
    startTime,
    notes = ''
  } = input;

  if (!clientName?.trim()) throw new Error('Informe o nome do cliente.');
  if (!isBusinessDay(dateIso) || isPastDate(dateIso)) throw new Error('Data indisponível para agendamento.');

  const property = await getPropertyById(propertyId);
  if (!property) throw new Error('Imóvel não encontrado.');
  const attendant = await resolveAttendant(refSlug);

  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${dateIso}:property:${property.id}`]);
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${dateIso}:attendant:${attendant?.id || 0}`]);

    const propertyAppointments = await client.query(
      `SELECT a.*, p.code AS property_code, p.title AS property_title, p.neighborhood, p.latitude, p.longitude, p.extra_transition_minutes
       FROM appointments a JOIN properties p ON p.id = a.property_id
       WHERE a.visit_date = $1 AND a.property_id = $2 AND a.status IN ('confirmed','scheduled','rescheduled')`,
      [dateIso, property.id]
    );

    const attendantAppointments = attendant?.id
      ? await client.query(
          `SELECT a.*, p.code AS property_code, p.title AS property_title, p.neighborhood, p.latitude, p.longitude, p.extra_transition_minutes
           FROM appointments a JOIN properties p ON p.id = a.property_id
           WHERE a.visit_date = $1 AND a.attendant_id = $2 AND a.status IN ('confirmed','scheduled','rescheduled')`,
          [dateIso, attendant.id]
        )
      : { rows: [] };

    const attachProperty = (row) => ({
      ...row,
      property: {
        id: row.property_id,
        code: row.property_code,
        title: row.property_title,
        neighborhood: row.neighborhood,
        latitude: row.latitude,
        longitude: row.longitude,
      extra_transition_minutes: row.extra_transition_minutes
      }
    });

    const slots = availableSlots({
      dateIso,
      property,
      propertyAppointments: propertyAppointments.rows.map(attachProperty),
      attendantAppointments: attendantAppointments.rows.map(attachProperty)
    });

    const chosen = slots.find((slot) => slot.start === startTime);
    if (!chosen) throw new Error('Este horário não está mais disponível. Atualize a agenda e escolha outro.');

    const id = crypto.randomUUID();
    const publicToken = crypto.randomUUID();
    const durationMinutes = durationForStart(startTime);
    const endTime = minutesToTime(timeToMinutes(startTime) + durationMinutes);
    const slotKey = `${property.code}|${dateIso}|${startTime}`;

    const result = await client.query(
      `INSERT INTO appointments
       (id, public_token, property_id, attendant_id, ref_slug, client_name, client_email, client_phone,
        visit_date, start_time, end_time, duration_minutes, status, notes, slot_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'confirmed',$13,$14)
       RETURNING *`,
      [
        id,
        publicToken,
        property.id,
        attendant?.id || null,
        refSlug,
        clientName.trim(),
        clientEmail.trim(),
        clientPhone.trim(),
        dateIso,
        startTime,
        endTime,
        durationMinutes,
        notes.trim(),
        slotKey
      ]
    );

    await client.query('COMMIT');
    return { ...result.rows[0], property, attendant };
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505' || error.code === '40001') {
      throw new Error('O horário acabou de ser reservado por outra pessoa. Escolha outro horário.');
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function getAppointmentByToken(token) {
  const result = await pool.query(
    `SELECT a.*, p.code, p.title, p.neighborhood, p.address, p.url, at.name AS attendant_name, at.email AS attendant_email
     FROM appointments a
     JOIN properties p ON p.id = a.property_id
     LEFT JOIN attendants at ON at.id = a.attendant_id
     WHERE a.public_token = $1`,
    [token]
  );
  return result.rows[0] || null;
}

export async function rescheduleAppointment(token, input) {
  const existing = await getAppointmentByToken(token);
  if (!existing) throw new Error('Agendamento não encontrado.');
  if (existing.status === 'cancelled') throw new Error('Um agendamento cancelado não pode ser remarcado.');
  if (!isBusinessDay(input.dateIso) || isPastDate(input.dateIso)) throw new Error('Data indisponível para remarcação.');

  const property = await getPropertyById(existing.property_id);
  if (!property) throw new Error('Imóvel não encontrado.');
  const attendant = await resolveAttendant(existing.ref_slug || 'atendimento');

  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${input.dateIso}:property:${property.id}`]);
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${input.dateIso}:attendant:${attendant?.id || 0}`]);

    const propertyRows = await client.query(
      `SELECT a.*, p.code AS property_code, p.title AS property_title, p.neighborhood, p.latitude, p.longitude, p.extra_transition_minutes
       FROM appointments a JOIN properties p ON p.id = a.property_id
       WHERE a.visit_date = $1 AND a.property_id = $2
         AND a.public_token <> $3 AND a.status IN ('confirmed','scheduled','rescheduled')`,
      [input.dateIso, property.id, token]
    );
    const attendantRows = attendant?.id
      ? await client.query(
          `SELECT a.*, p.code AS property_code, p.title AS property_title, p.neighborhood, p.latitude, p.longitude, p.extra_transition_minutes
           FROM appointments a JOIN properties p ON p.id = a.property_id
           WHERE a.visit_date = $1 AND a.attendant_id = $2
             AND a.public_token <> $3 AND a.status IN ('confirmed','scheduled','rescheduled')`,
          [input.dateIso, attendant.id, token]
        )
      : { rows: [] };

    const attachProperty = (row) => ({
      ...row,
      property: {
        id: row.property_id,
        code: row.property_code,
        title: row.property_title,
        neighborhood: row.neighborhood,
        latitude: row.latitude,
        longitude: row.longitude,
        extra_transition_minutes: row.extra_transition_minutes
      }
    });

    const slots = availableSlots({
      dateIso: input.dateIso,
      property,
      propertyAppointments: propertyRows.rows.map(attachProperty),
      attendantAppointments: attendantRows.rows.map(attachProperty)
    });
    const chosen = slots.find((slot) => slot.start === input.startTime);
    if (!chosen) throw new Error('Este horário não está disponível para remarcação.');

    const result = await client.query(
      `UPDATE appointments
       SET visit_date=$1, start_time=$2, end_time=$3, duration_minutes=$4, status='rescheduled',
           slot_key=$5, updated_at=NOW()
       WHERE public_token=$6 AND status <> 'cancelled' RETURNING *`,
      [input.dateIso, input.startTime, chosen.end, chosen.durationMinutes,
       `${existing.code}|${input.dateIso}|${input.startTime}`, token]
    );
    await client.query('COMMIT');
    return result.rows[0] || null;
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505' || error.code === '40001') {
      throw new Error('O horário acabou de ser ocupado. Escolha outro horário.');
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function cancelAppointment(token) {
  const result = await pool.query(
    `UPDATE appointments SET status = 'cancelled', updated_at = NOW()
     WHERE public_token = $1 AND status IN ('confirmed','scheduled','rescheduled') RETURNING *`,
    [token]
  );
  return result.rows[0] || null;
}
