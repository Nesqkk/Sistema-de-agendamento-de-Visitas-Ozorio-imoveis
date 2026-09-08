import express from 'express';
import { listProperties, getNeighborhoods } from '../services/propertyService.js';
import { getAppointmentByToken, cancelAppointment } from '../services/appointmentService.js';
import { buildIcs, googleCalendarLink, createClientOAuthUrl, addToClientCalendar } from '../services/calendarService.js';

export const publicRouter = express.Router();

publicRouter.get('/', (_req, res) => res.redirect('/agendar'));

publicRouter.get('/agendar', async (req, res, next) => {
  try {
    const rescheduleToken = String(req.query.remarcar || '');
    const existing = rescheduleToken ? await getAppointmentByToken(rescheduleToken) : null;
    if (rescheduleToken && !existing) return res.status(404).render('not-found');

    const properties = await listProperties({ q: req.query.q || '', neighborhood: req.query.bairro || '' });
    const neighborhoods = await getNeighborhoods();
    res.render('schedule', {
      properties,
      neighborhoods,
      ref: existing?.ref_slug || req.query.ref || 'atendimento',
      clientName: existing?.client_name || req.query.nome || '',
      selectedCode: existing?.code || req.query.codigo || '',
      rescheduleToken,
      query: req.query.q || '',
      bairro: req.query.bairro || ''
    });
  } catch (error) {
    next(error);
  }
});

publicRouter.get('/sucesso/:token', async (req, res, next) => {
  try {
    const appointment = await getAppointmentByToken(req.params.token);
    if (!appointment) return res.status(404).render('not-found');
    return res.render('success', { appointment });
  } catch (error) {
    next(error);
  }
});

publicRouter.get('/calendar/:token.ics', async (req, res, next) => {
  try {
    const appointment = await getAppointmentByToken(req.params.token);
    if (!appointment) return res.sendStatus(404);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="visita-${appointment.code}.ics"`);
    return res.send(buildIcs(appointment));
  } catch (error) {
    next(error);
  }
});

publicRouter.get('/google-calendar/:token', async (req, res, next) => {
  try {
    const appointment = await getAppointmentByToken(req.params.token);
    if (!appointment) return res.sendStatus(404);
    return res.redirect(googleCalendarLink(appointment));
  } catch (error) {
    next(error);
  }
});


publicRouter.get('/google/connect/:token', async (req, res, next) => {
  try {
    const appointment = await getAppointmentByToken(req.params.token);
    if (!appointment) return res.sendStatus(404);
    const url = await createClientOAuthUrl(req.params.token);
    return res.redirect(url);
  } catch (error) {
    next(error);
  }
});

publicRouter.get('/google/callback', async (req, res, next) => {
  try {
    const token = String(req.query.state || '');
    const code = String(req.query.code || '');
    const appointment = await getAppointmentByToken(token);
    if (!appointment || !code) return res.status(400).send('Callback do Google inválido.');
    await addToClientCalendar({ appointment, code });
    return res.redirect(`/sucesso/${token}?google=ok`);
  } catch (error) {
    next(error);
  }
});

publicRouter.post('/cancelar/:token', async (req, res, next) => {
  try {
    await cancelAppointment(req.params.token);
    return res.redirect(`/sucesso/${req.params.token}`);
  } catch (error) {
    next(error);
  }
});
