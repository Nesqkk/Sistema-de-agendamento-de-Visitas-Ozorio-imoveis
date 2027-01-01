import test from 'node:test';
import assert from 'node:assert/strict';
import { Settings } from 'luxon';
import { config } from '../src/config.js';
import { availableSlots, bookingWindow, isBusinessDay, isWithinBookingWindow } from '../src/services/scheduleService.js';
import { estimateTravelMinutes } from '../src/services/logisticsService.js';
import { canAddToCalendar } from '../src/services/appointmentService.js';
import { confirmationLink, whatsappLink } from '../src/services/visitMessages.js';
import { buildIcs, googleCalendarLink } from '../src/services/calendarService.js';

const visit = {
  id: 'teste-interno', public_token: 'link-privado', code: 'A101', title: 'Apartamento',
  client_name: 'Cliente Teste', client_phone: '(41) 90000-0000',
  visit_date: '2027-01-04', start_time: '16:30:00', end_time: '17:00:00'
};

test('janela inclui o dia local e o 14º dia, sem aceitar datas ou formatos inválidos', (t) => {
  const now = Settings.now;
  const zone = config.timezone;
  t.after(() => { Settings.now = now; config.timezone = zone; });
  config.timezone = 'America/Sao_Paulo';
  Settings.now = () => Date.parse('2027-01-01T01:00:00Z');
  assert.deepEqual(bookingWindow(), { min: '2026-12-31', max: '2027-01-14' });
  assert.equal(isWithinBookingWindow('2026-12-31'), true);
  assert.equal(isWithinBookingWindow('2027-01-14'), true);
  for (const invalid of ['2026-12-30', '2027-01-15', '2027-01-04T11:00', '2027-01-00', null]) {
    assert.equal(isWithinBookingWindow(invalid), false);
  }
  assert.equal(isBusinessDay('2027-01-01'), false);
  assert.equal(isBusinessDay('2027-01-02'), false);
});

test('a grade mostra o bloqueio e a gravação considera apenas horários livres', () => {
  const appointment = { status: 'pending', start_time: '09:00', end_time: '10:00' };
  const args = { dateIso: '2099-09-01', property: {}, propertyAppointments: [appointment] };
  const rows = availableSlots({ ...args, includeUnavailable: true });
  assert.equal(rows.find((s) => s.start === '09:10').reason, 'reserved');
  assert.deepEqual(availableSlots(args), rows.filter((s) => s.available));
  const other = availableSlots({ ...args, propertyAppointments: [], attendantAppointments: [appointment], includeUnavailable: true });
  assert.equal(other.find((s) => s.start === '09:10').reason, 'conflict');
  const cancelled = { ...appointment, status: 'cancelled' };
  const free = availableSlots({ ...args, propertyAppointments: [cancelled], attendantAppointments: [cancelled] });
  assert.ok(free.some((s) => s.start === '09:10'));
});

test('coordenadas ausentes, vazias ou inválidas usam os bairros', () => {
  for (const coord of [null, undefined, '  ', 'abc', 1000]) {
    const from = { latitude: coord, longitude: coord, neighborhood: 'Centro' };
    assert.equal(estimateTravelMinutes(from, { ...from, neighborhood: 'Costeira' }), 20);
  }
});

test('o WhatsApp só prepara a mensagem e não inclui o link de gerenciamento', () => {
  assert.equal(whatsappLink('', 'teste'), '');
  const url = new URL(confirmationLink(visit));
  assert.equal(url.origin, 'https://wa.me');
  assert.equal(url.pathname, '/5541900000000');
  assert.match(url.searchParams.get('text'), /A101 em 04\/01\/2027, das 16:30 às 17:00/);
  assert.ok(!url.href.includes(visit.public_token));
});

test('calendários respeitam o status e o fuso da visita', (t) => {
  const zone = config.timezone;
  t.after(() => { config.timezone = zone; });
  config.timezone = 'America/Sao_Paulo';
  for (const status of ['pending', 'cancelled', '']) assert.equal(canAddToCalendar(status), false);
  for (const status of ['confirmed', 'scheduled', 'rescheduled']) assert.equal(canAddToCalendar(status), true);
  const event = buildIcs(visit);
  assert.match(event, /DTSTART:20270104T193000Z/);
  assert.match(event, /DTEND:20270104T200000Z/);
  assert.ok(!event.includes(visit.public_token));
  assert.equal(new URL(googleCalendarLink(visit)).searchParams.get('dates'), '20270104T193000Z/20270104T200000Z');
});

test('o recibo da solicitação e a confirmação têm textos distintos, sem SMTP real', async (t) => {
  const { default: nodemailer } = await import('nodemailer');
  const { sendAppointmentConfirmation } = await import('../src/services/emailService.js');
  const enabled = config.mail.enabled;
  t.after(() => { config.mail.enabled = enabled; });
  const messages = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail: async (message) => messages.push(message)
  }));
  config.mail.enabled = true;
  for (const status of ['pending', 'confirmed']) {
    await sendAppointmentConfirmation({ ...visit, client_email: 'teste@example.com', status });
  }
  assert.equal(messages.length, 2);
  assert.match(messages[0].subject, /Solicitação recebida/);
  assert.match(messages[1].subject, /Visita confirmada/);
  assert.match(messages[1].text, /04\/01\/2027/);
});
