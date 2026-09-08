import express from 'express';
import { getAvailability, createAppointment, rescheduleAppointment } from '../services/appointmentService.js';
import { listProperties } from '../services/propertyService.js';
import { sendAppointmentConfirmation } from '../services/emailService.js';
import { addToInternalCalendar } from '../services/calendarService.js';

export const apiRouter = express.Router();

apiRouter.get('/properties', async (req, res, next) => {
  try {
    const properties = await listProperties({ q: req.query.q || '', neighborhood: req.query.neighborhood || '' });
    res.json({ properties });
  } catch (error) {
    next(error);
  }
});

apiRouter.get('/availability', async (req, res) => {
  try {
    const { date, propertyId, ref = 'atendimento', excludeToken = '' } = req.query;
    if (!date || !propertyId) return res.status(400).json({ error: 'Informe date e propertyId.' });
    const slots = await getAvailability({ dateIso: date, propertyId: Number(propertyId), refSlug: ref, excludeToken });
    return res.json({ slots });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

apiRouter.post('/appointments', async (req, res) => {
  try {
    const appointment = await createAppointment({
      propertyId: Number(req.body.propertyId),
      refSlug: req.body.ref || 'atendimento',
      clientName: req.body.clientName,
      clientEmail: req.body.clientEmail,
      clientPhone: req.body.clientPhone,
      dateIso: req.body.date,
      startTime: req.body.startTime,
      notes: req.body.notes
    });

    Promise.allSettled([
      sendAppointmentConfirmation(appointment),
      addToInternalCalendar(appointment)
    ]).then((results) => {
      const failures = results.filter((r) => r.status === 'rejected');
      if (failures.length) console.error('[integracoes] falha não bloqueante:', failures.map((f) => f.reason?.message));
    });

    return res.status(201).json({
      ok: true,
      token: appointment.public_token,
      redirect: `/sucesso/${appointment.public_token}`
    });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});

apiRouter.post('/appointments/:token/reschedule', async (req, res) => {
  try {
    await rescheduleAppointment(req.params.token, { dateIso: req.body.date, startTime: req.body.startTime });
    return res.json({ ok: true, redirect: `/sucesso/${req.params.token}` });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
});
