import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const publish = mock.fn(async () => true);
mock.module(new URL('../events/appointment-reminder.publisher.js', import.meta.url).href, {
  exports: { publishAppointmentReminderEvent: publish },
});

const reminders = await import('../services/manageUpcommingAppointments.js');

const appointment = (appointment_id, appointment_datetime = new Date(Date.now() + 5 * 60_000)) => ({
  appointment_id,
  appointment_datetime: appointment_datetime.toISOString(),
  patient_user_id: 11,
  doctor_user_id: 22,
});

describe('appointment reminder state', () => {
  it('adds appointments and publishes each pending reminder once', async () => {
    reminders.syncAppointments([appointment('a')]);
    const pending = reminders.getPendingAppointmentReminders();
    assert.equal(pending.length, 1);

    await reminders.publishPendingAppointmentReminders();

    assert.equal(publish.mock.callCount(), 1);
    assert.deepEqual(publish.mock.calls[0].arguments[0], {
      appointment_id: 'a',
      patient_user_id: 11,
      doctor_user_id: 22,
      appointment_datetime: pending[0].appointment_datetime,
      reminder_type: 'TEN_MINUTE',
    });
    assert.equal(reminders.getPendingAppointmentReminders().length, 0);
  });

  it('updates appointment data while preserving a published reminder flag', async () => {
    reminders.syncAppointments([appointment('a')]);
    await reminders.publishPendingAppointmentReminders();
    reminders.syncAppointments([{ ...appointment('a'), patient_user_id: 99 }]);

    assert.equal(reminders.getPendingAppointmentReminders().length, 0);
  });

  it('removes appointments no longer returned by the upstream service', () => {
    reminders.syncAppointments([appointment('remove-me')]);
    reminders.syncAppointments([]);

    assert.deepEqual(reminders.getPendingAppointmentReminders(), []);
  });

  it('continues publishing other appointments after one publish failure', async () => {
    reminders.syncAppointments([appointment('failed'), appointment('good')]);
    const callsBefore = publish.mock.callCount();
    publish.mock.mockImplementationOnce(async () => {
      throw new Error('temporary broker failure');
    });

    await reminders.publishPendingAppointmentReminders();

    assert.equal(publish.mock.callCount(), callsBefore + 2);
    assert.equal(reminders.getPendingAppointmentReminders().length, 1);
    assert.equal(reminders.getPendingAppointmentReminders()[0].appointment_id, 'failed');
  });

  it('keeps a failed reminder pending so a later cron run can retry it', async () => {
    reminders.syncAppointments([appointment('retry')]);
    publish.mock.mockImplementationOnce(async () => {
      throw new Error('temporary broker failure');
    });

    await reminders.publishPendingAppointmentReminders();
    assert.equal(reminders.getPendingAppointmentReminders()[0].appointment_id, 'retry');

    await reminders.publishPendingAppointmentReminders();
    assert.equal(reminders.getPendingAppointmentReminders().length, 0);
  });
});
