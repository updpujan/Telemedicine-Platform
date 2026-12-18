import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { appointmentCreateSchema } from '../schema/appointment.schema.js';

const request = (appointment_date) => ({
  package_id: 1,
  appointment_date,
  start_time: '09:00',
  end_time: '09:30',
  reason: 'Consultation',
});

describe('appointment date validation', () => {
  it('accepts valid calendar and leap-year dates without timezone conversion', () => {
    for (const date of ['2026-02-28', '2024-02-29', '2000-02-29', '9999-12-31']) {
      assert.equal(appointmentCreateSchema.safeParse(request(date)).success, true, date);
    }
  });

  it('rejects impossible dates and invalid leap years', () => {
    for (const date of [
      '2026-02-30',
      '2026-13-10',
      '2026-04-31',
      '2023-02-29',
      '1900-02-29',
      '0000-01-01',
    ]) {
      assert.equal(appointmentCreateSchema.safeParse(request(date)).success, false, date);
    }
  });

  it('rejects incorrect formats and out-of-range day boundaries', () => {
    for (const date of ['2026/02/28', '26-02-28', '2026-2-08', '2026-01-00', '2026-01-32']) {
      assert.equal(appointmentCreateSchema.safeParse(request(date)).success, false, date);
    }
  });
});
