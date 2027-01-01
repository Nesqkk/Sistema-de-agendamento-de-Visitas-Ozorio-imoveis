import express from 'express';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { requireAdmin } from '../middleware/auth.js';
import { appointmentsToCsv } from '../services/csvService.js';
import { syncProperties } from '../services/scraperService.js';
import { confirmAppointment, canAddToCalendar } from '../services/appointmentService.js';
import { sendAppointmentConfirmation } from '../services/emailService.js';
import { addToInternalCalendar } from '../services/calendarService.js';
import { confirmationLink } from '../services/visitMessages.js';
import { formatVisitDate } from '../utils/time.js';

export const adminRouter = express.Router();

function safeCompare(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

adminRouter.get('/login', (req, res) => res.render('admin/login', { error: null }));

adminRouter.post('/login', (req, res) => {
  const ok = safeCompare(req.body.email || '', config.adminEmail) && safeCompare(req.body.password || '', config.adminPassword);
  if (!ok) return res.status(401).render('admin/login', { error: 'E-mail ou senha inválidos.' });
  req.session.isAdmin = true;
  return res.redirect('/painel');
});

adminRouter.post('/logout', requireAdmin, (req, res) => {
  req.session.destroy(() => res.redirect('/painel/login'));
});

adminRouter.get('/', requireAdmin, async (req, res, next) => {
  try {
    const values = [config.timezone];
    const where = ['1=1'];
    if (req.query.data) {
      values.push(req.query.data);
      where.push(`a.visit_date = $${values.length}`);
    }
    if (req.query.status) {
      values.push(req.query.status);
      where.push(`a.status = $${values.length}`);
      if (req.query.status === 'pending') {
        where.push('a.visit_date + a.start_time > (NOW() AT TIME ZONE $1)');
      }
    }
    const result = await pool.query(
      `SELECT a.*, p.code, p.title, p.neighborhood, at.name AS attendant_name,
              a.visit_date + a.start_time > (NOW() AT TIME ZONE $1) AS upcoming
       FROM appointments a
       JOIN properties p ON p.id = a.property_id
       LEFT JOIN attendants at ON at.id = a.attendant_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.visit_date DESC, a.start_time DESC LIMIT 500`,
      values
    );
    const counts = await pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE active = TRUE) AS active_properties,
        (SELECT COUNT(*) FROM appointments WHERE status IN ('pending','confirmed','scheduled','rescheduled')
          AND visit_date + end_time > (NOW() AT TIME ZONE $1)) AS active_appointments,
        (SELECT COUNT(*) FROM appointments WHERE status='pending'
          AND visit_date + start_time > (NOW() AT TIME ZONE $1)) AS pending_appointments
       FROM properties`,
      [config.timezone]
    );
    res.render('admin/dashboard', {
      rows: result.rows.map((row) => ({
        ...row,
        visitDate: formatVisitDate(row.visit_date),
        whatsapp: row.upcoming && canAddToCalendar(row.status) ? confirmationLink(row) : ''
      })),
      notice: req.query.notice || '',
      stats: counts.rows[0],
      baseUrl: config.baseUrl,
      filterDate: req.query.data || '',
      filterStatus: req.query.status || ''
    });
  } catch (error) {
    next(error);
  }
});

adminRouter.get('/csv', requireAdmin, async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT a.*, p.code, p.title, p.neighborhood, at.name AS attendant_name
       FROM appointments a
       JOIN properties p ON p.id = a.property_id
       LEFT JOIN attendants at ON at.id = a.attendant_id
       ORDER BY a.visit_date, a.start_time`
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="agendamentos.csv"');
    return res.send(appointmentsToCsv(result.rows));
  } catch (error) {
    next(error);
  }
});

adminRouter.post('/appointments/:id/confirm', requireAdmin, async (req, res) => {
  const appointment = await confirmAppointment(req.params.id, req.body?.slotKey);
  if (!appointment) return res.redirect(303, '/painel?notice=changed');

  const results = await Promise.allSettled([
    sendAppointmentConfirmation(appointment),
    addToInternalCalendar(appointment)
  ]);
  const failed = results.some((result) => result.status === 'rejected');
  return res.redirect(303, failed ? '/painel?notice=integration' : '/painel?notice=confirmed');
});

adminRouter.post('/appointments/:id/cancel', requireAdmin, async (req, res, next) => {
  try {
    await pool.query("UPDATE appointments SET status='cancelled', updated_at=NOW() WHERE id=$1", [req.params.id]);
    return res.redirect('/painel');
  } catch (error) {
    next(error);
  }
});

adminRouter.post('/sync-properties', requireAdmin, async (_req, res, next) => {
  try {
    const result = await syncProperties();
    return res.redirect(`/painel?sync=${result.count}`);
  } catch (error) {
    next(error);
  }
});
