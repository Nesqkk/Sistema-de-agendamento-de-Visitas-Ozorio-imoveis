import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { Settings } from 'luxon';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('PostgreSQL • solicitação, conflitos, aprovação e cancelamento', {
  skip: databaseUrl ? false : 'Defina TEST_DATABASE_URL para testar com PostgreSQL'
}, async (t) => {
  const schema = 'agenda_test_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Client({ connectionString: databaseUrl });
  await admin.connect();
  t.after(async () => {
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(databaseUrl);
  url.searchParams.set('options', `-c search_path=${schema}`);
  process.env.DATABASE_URL = url.href;
  process.env.APP_TIMEZONE = 'America/Sao_Paulo';

  const { pool } = await import('../src/db/pool.js');
  const { createAppointment, confirmAppointment, cancelAppointment, getAvailability,
    rescheduleAppointment, getAppointmentByToken } = await import('../src/services/appointmentService.js');
  try {
    assert.equal((await pool.query('SELECT current_schema() AS name')).rows[0].name, schema);
    const sql = await readFile(new URL('../src/db/schema.sql', import.meta.url), 'utf8');
    await pool.query(sql);
    await pool.query(sql);
    await pool.query(`INSERT INTO properties (code, title, neighborhood)
      VALUES ('A', 'Apartamento', 'Centro'), ('B', 'Casa', 'Costeira')`);
    await pool.query("INSERT INTO attendants (slug, name) VALUES ('segundo', 'Segundo')");
    Settings.now = () => Date.parse('2099-09-01T10:00:00Z');
    const input = { dateIso: '2099-09-01', startTime: '09:00', propertyId: 1, clientName: 'Teste' };
    const results = await Promise.allSettled([createAppointment(input), createAppointment(input)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    const saved = results.find((r) => r.status === 'fulfilled').value;
    assert.equal(saved.status, 'pending');
    assert.equal(saved.visit_date, input.dateIso);
    const token = saved.public_token;
    const slots = await getAvailability({ ...input, refSlug: 'segundo' });
    assert.equal(slots.find((s) => s.start === '09:10').reason, 'reserved');
    await assert.rejects(createAppointment({ ...input, refSlug: 'segundo', startTime: '09:10' }), /disponível/);
    await assert.rejects(createAppointment({ ...input, propertyId: 2, startTime: '10:10' }), /disponível/);
    await assert.rejects(createAppointment({ ...input, dateIso: '2099-09-16' }), /14 dias/);
    const moved = await rescheduleAppointment(token, { ...input, startTime: '16:30' });
    assert.equal(moved.status, 'pending');
    assert.equal(moved.slot_key, 'A|2099-09-01|16:30');
    assert.equal(moved.end_time, '17:00:00');
    assert.equal(await confirmAppointment(saved.id, saved.slot_key), null);
    const approved = await confirmAppointment(moved.id, moved.slot_key);
    assert.equal(approved.status, 'confirmed');
    assert.equal(approved.code, 'A');
    assert.equal(await confirmAppointment(moved.id, moved.slot_key), null);
    const changed = await rescheduleAppointment(token, input);
    assert.equal(changed.status, 'rescheduled');
    assert.equal((await getAppointmentByToken(token)).start_time, '09:00:00');
    assert.equal((await cancelAppointment(token)).status, 'cancelled');
    await assert.rejects(rescheduleAppointment(token, input), /cancelado/);
    const replacement = await createAppointment(input);
    assert.equal((await cancelAppointment(replacement.public_token)).status, 'cancelled');
    assert.equal(await confirmAppointment(replacement.id, replacement.slot_key), null);

    for (const alternate of [{ propertyId: 2 }, { refSlug: 'segundo' }]) {
      const attempts = await Promise.allSettled([
        createAppointment(input),
        createAppointment({ ...input, ...alternate, startTime: '09:20' })
      ]);
      const accepted = attempts.filter((r) => r.status === 'fulfilled');
      assert.equal(accepted.length, 1);
      await cancelAppointment(accepted[0].value.public_token);
    }
  } finally {
    Settings.now = () => Date.now();
    await pool.end();
  }
});
