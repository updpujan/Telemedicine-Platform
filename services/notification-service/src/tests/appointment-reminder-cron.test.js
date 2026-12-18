import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const cronMock = { callback: null };
const appointmentsMock = { request: null, fail: false, calls: 0 };
const reminderMock = { synced: [], published: 0, fail: false };

mock.module('node-cron', {
  exports: { default: { schedule: (_expression, callback) => (cronMock.callback = callback) } },
});
mock.module(new URL('../grpc/clients/appointment.client.js', import.meta.url).href, {
  exports: {
    getUpcomingAppointments: async (request) => {
      appointmentsMock.calls += 1;
      appointmentsMock.request = request;
      if (appointmentsMock.fail) throw new Error('doctor service unavailable');
      return { appointments: [] };
    },
  },
});
mock.module(new URL('../services/manageUpcommingAppointments.js', import.meta.url).href, {
  exports: {
    syncAppointments: (appointments) => reminderMock.synced.push(appointments),
    publishPendingAppointmentReminders: async () => {
      reminderMock.published += 1;
      if (reminderMock.fail) throw new Error('broker unavailable');
    },
  },
});

const startAppointmentReminderCron = (await import('../cron-jobs/appointmentReminder.cron.js'))
  .default;

describe('appointment reminder cron', () => {
  it('fetches the next ten minutes and publishes reminders', async () => {
    await startAppointmentReminderCron();
    const before = Date.now();
    await cronMock.callback();
    const from = Date.parse(appointmentsMock.request.from_datetime);
    const to = Date.parse(appointmentsMock.request.to_datetime);

    assert.ok(from >= before);
    assert.equal(to - from, 10 * 60 * 1000);
    assert.deepEqual(reminderMock.synced.at(-1), []);
    assert.equal(reminderMock.published, 1);
  });

  it('catches a recoverable fetch failure and allows a later scheduled run', async () => {
    await startAppointmentReminderCron();
    appointmentsMock.fail = true;
    const callsBefore = appointmentsMock.calls;
    await cronMock.callback();
    appointmentsMock.fail = false;
    await cronMock.callback();

    assert.equal(appointmentsMock.calls, callsBefore + 2);
    assert.equal(reminderMock.published, 2);
  });

  it('resets its running guard when reminder publishing fails', async () => {
    await startAppointmentReminderCron();
    reminderMock.fail = true;
    await cronMock.callback();
    reminderMock.fail = false;
    const callsBefore = appointmentsMock.calls;
    await cronMock.callback();

    assert.equal(appointmentsMock.calls, callsBefore + 1);
    assert.equal(reminderMock.published, 4);
  });
});
