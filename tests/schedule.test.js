import test from 'node:test';
import assert from 'node:assert/strict';
import { availableSlots, baseCandidateSlots, durationForStart, slotFitsRoute } from '../src/services/scheduleService.js';

const propertyA = { neighborhood: 'Centro', latitude: null, longitude: null };
const propertyB = { neighborhood: 'Costeira', latitude: null, longitude: null };

test('visitas comuns duram 60 minutos', () => {
  assert.equal(durationForStart('14:10'), 60);
});

test('16:00 e 16:30 duram 30 minutos', () => {
  assert.equal(durationForStart('16:00'), 30);
  assert.equal(durationForStart('16:30'), 30);
});

test('bloqueia sobreposição de horário', () => {
  const ok = slotFitsRoute({
    slotStart: '10:00', slotDuration: 60, property: propertyB,
    appointments: [{ start_time: '10:30', end_time: '11:30', property: propertyA }]
  });
  assert.equal(ok, false);
});

test('bloqueia transição sem tempo de deslocamento', () => {
  const ok = slotFitsRoute({
    slotStart: '11:00', slotDuration: 60, property: propertyB,
    appointments: [{ start_time: '09:40', end_time: '10:40', property: propertyA }]
  });
  assert.equal(ok, false);
});

test('aceita transição com margem suficiente', () => {
  const ok = slotFitsRoute({
    slotStart: '11:20', slotDuration: 60, property: propertyB,
    appointments: [{ start_time: '09:40', end_time: '10:40', property: propertyA }]
  });
  assert.equal(ok, true);
});


test('grade respeita janelas e exceções finais', () => {
  // Segunda-feira sem feriado conhecida; a função ainda removerá horários passados apenas se for hoje.
  const slots = baseCandidateSlots('2099-09-01');
  assert.equal(slots[0], '08:40');
  assert.ok(slots.includes('10:50'));
  assert.ok(!slots.includes('11:00'));
  assert.ok(slots.includes('13:10'));
  assert.ok(slots.includes('15:30'));
  assert.ok(slots.includes('16:00'));
  assert.ok(slots.includes('16:30'));
});

test('bloqueia sobreposição do mesmo imóvel mesmo com outro atendente', () => {
  const slots = availableSlots({
    dateIso: '2099-09-01',
    property: propertyA,
    propertyAppointments: [{
      status: 'confirmed', start_time: '09:00', end_time: '10:00', property: propertyA
    }],
    attendantAppointments: []
  });
  assert.ok(!slots.some((slot) => slot.start === '09:30'));
});
