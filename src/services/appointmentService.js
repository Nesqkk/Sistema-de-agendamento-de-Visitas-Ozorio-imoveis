import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { config } from '../config.js';
import { availableSlots, isBusinessDay, isWithinBookingWindow } from './scheduleService.js';
import { getPropertyById } from './propertyService.js';

const activeStatuses = ['pending', 'confirmed', 'scheduled', 'rescheduled'];
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function canAddToCalendar(status) {
  return ['confirmed', 'scheduled', 'rescheduled'].includes(status);
}

export async function resolveAttendant(refSlug) {
  const slug = String(refSlug || 'atendimento').trim().toLowerCase();
  const result = await pool.query(
    `SELECT * FROM attendants WHERE active AND slug IN ($1, 'atendimento')
     ORDER BY (slug = $1) DESC LIMIT 1`,
    [slug]
  );
  return result.rows[0] || null;
}

// A consulta, a criação e a remarcação devem aplicar os mesmos bloqueios.
export async function loadDayAppointments(dateIso, propertyId, attendantId, db = pool, excludeToken = '') {
  const { rows } = await db.query(
    `SELECT a.start_time, a.end_time, a.status, a.property_id = $2 AS same_property,
            a.attendant_id = $3 AS same_attendant, p.code, p.neighborhood, p.latitude,
            p.longitude, p.extra_transition_minutes
       FROM appointments a JOIN properties p ON p.id = a.property_id
      WHERE a.visit_date = $1 AND (a.property_id = $2 OR a.attendant_id = $3)
        AND a.status = ANY($4::varchar[])
        AND ($5::uuid IS NULL OR a.public_token <> $5)`,
    [dateIso, propertyId, attendantId, activeStatuses, excludeToken || null]
  );
  return {
    propertyAppointments: rows.filter((row) => row.same_property),
    attendantAppointments: rows.filter((row) => row.same_attendant).map((row) => ({
      start_time: row.start_time, end_time: row.end_time, status: row.status, property: row
    }))
  };
}

export async function getAvailability({ dateIso, propertyId, refSlug, excludeToken = '' }) {
  if (!isWithinBookingWindow(dateIso) || !isBusinessDay(dateIso)) return [];
  const property = await getPropertyById(propertyId);
  if (!property) throw new Error('Imóvel não encontrado.');
  let attendantId;
  if (excludeToken) {
    const existing = await getAppointmentByToken(excludeToken);
    if (!existing || existing.property_id !== property.id || !activeStatuses.includes(existing.status)) {
      throw new Error('Agendamento indisponível para remarcação.');
    }
    attendantId = existing.attendant_id;
  } else {
    attendantId = (await resolveAttendant(refSlug))?.id;
  }
  const day = await loadDayAppointments(dateIso, property.id, attendantId, pool, excludeToken);
  return availableSlots({ dateIso, property, ...day, includeUnavailable: true });
}

function validateDate(dateIso) {
  if (!isWithinBookingWindow(dateIso) || !isBusinessDay(dateIso)) {
    throw new Error('Escolha um dia útil entre hoje e os próximos 14 dias.');
  }
}

async function reserveSlot({ property, attendantId, dateIso, startTime, excludeToken }, save) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${dateIso}:property:${property.id}`]);
    if (attendantId) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${dateIso}:attendant:${attendantId}`]);
    }
    const day = await loadDayAppointments(dateIso, property.id, attendantId, client, excludeToken);
    const chosen = availableSlots({ dateIso, property, ...day }).find((slot) => slot.start === startTime);
    if (!chosen) throw new Error('Este horário não está mais disponível. Escolha outro horário.');

    const slotKey = `${property.code}|${dateIso}|${chosen.start}`;
    const result = await save(client, chosen, slotKey);
    if (!result.rowCount) throw new Error('O agendamento foi alterado. Atualize a página.');
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505' || error.code === '40001') {
      throw new Error('A agenda mudou. Atualize os horários e tente novamente.');
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function createAppointment(input) {
  const {
    propertyId, refSlug = 'atendimento', clientName, clientEmail = '', clientPhone = '',
    dateIso, startTime, notes = ''
  } = input;
  if (typeof clientName !== 'string' || !clientName.trim() || clientName.length > 160) {
    throw new Error('Informe o nome do cliente com até 160 caracteres.');
  }
  if (typeof clientEmail !== 'string' || clientEmail.length > 255 ||
      (clientEmail.trim() && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(clientEmail.trim()))) {
    throw new Error('Informe um e-mail válido.');
  }
  if (typeof clientPhone !== 'string' || clientPhone.length > 60 || typeof notes !== 'string' || notes.length > 1000) {
    throw new Error('Confira o telefone e a observação.');
  }
  validateDate(dateIso);
  const property = await getPropertyById(propertyId);
  if (!property) throw new Error('Imóvel não encontrado.');
  const attendant = await resolveAttendant(refSlug);
  const row = await reserveSlot(
    { property, attendantId: attendant?.id, dateIso, startTime },
    (client, slot, key) => client.query(
      `INSERT INTO appointments
       (id, public_token, property_id, attendant_id, ref_slug, client_name, client_email, client_phone,
        visit_date, start_time, end_time, duration_minutes, status, notes, slot_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'pending',$13,$14) RETURNING *`,
      [crypto.randomUUID(), crypto.randomUUID(), property.id, attendant?.id, refSlug,
       clientName.trim(), clientEmail.trim(), clientPhone.trim(), dateIso, slot.start, slot.end,
       slot.durationMinutes, notes.trim(), key]
    )
  );
  return { ...row, code: property.code, address: property.address, attendant_email: attendant?.email };
}

const details = `SELECT a.*, p.code, p.title, p.neighborhood, p.address, p.url,
  at.name AS attendant_name, at.email AS attendant_email, at.phone AS attendant_phone`;
const joins = `JOIN properties p ON p.id = a.property_id
  LEFT JOIN attendants at ON at.id = a.attendant_id`;

export async function getAppointmentByToken(token) {
  if (!uuid.test(token)) return null;
  const result = await pool.query(
    `${details} FROM appointments a ${joins} WHERE a.public_token = $1`, [token]
  );
  return result.rows[0] || null;
}

// A chave exibida no painel precisa continuar igual à do horário aprovado.
export async function confirmAppointment(id, slotKey) {
  if (!uuid.test(id) || !slotKey) return null;
  const result = await pool.query(
    `WITH approved AS (
       UPDATE appointments SET status = 'confirmed', updated_at = NOW()
        WHERE id = $1 AND status = 'pending' AND slot_key = $2
          AND visit_date + start_time > (NOW() AT TIME ZONE $3)
       RETURNING *
     ) ${details} FROM approved a ${joins}`,
    [id, slotKey, config.timezone]
  );
  return result.rows[0] || null;
}

export async function rescheduleAppointment(token, { dateIso, startTime }) {
  const existing = await getAppointmentByToken(token);
  if (!existing) throw new Error('Agendamento não encontrado.');
  if (!activeStatuses.includes(existing.status)) {
    throw new Error('Um agendamento cancelado não pode ser remarcado.');
  }
  validateDate(dateIso);
  const property = await getPropertyById(existing.property_id);
  if (!property) throw new Error('Imóvel não encontrado.');

  return reserveSlot(
    { property, attendantId: existing.attendant_id, dateIso, startTime, excludeToken: token },
    (client, slot, key) => client.query(
      `UPDATE appointments
          SET visit_date=$1, start_time=$2, end_time=$3, duration_minutes=$4,
              slot_key=$5, status=CASE WHEN status='pending' THEN 'pending' ELSE 'rescheduled' END,
              updated_at=NOW()
        WHERE public_token=$6 AND slot_key=$7 AND status=$8 RETURNING *`,
      [dateIso, slot.start, slot.end, slot.durationMinutes, key, token, existing.slot_key, existing.status]
    )
  );
}

export async function cancelAppointment(token) {
  if (!uuid.test(token)) return null;
  const result = await pool.query(
    `UPDATE appointments SET status = 'cancelled', updated_at = NOW()
     WHERE public_token = $1 AND status = ANY($2::varchar[]) RETURNING *`,
    [token, activeStatuses]
  );
  return result.rows[0] || null;
}
