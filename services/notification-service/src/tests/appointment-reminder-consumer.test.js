import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const consumerMocks = { onMessage: null, sent: [], acked: [], nacked: [] };
const channel = {
  assertExchange: mock.fn(async () => undefined),
  assertQueue: mock.fn(async () => undefined),
  bindQueue: mock.fn(async () => undefined),
  prefetch: mock.fn(async () => undefined),
  consume: mock.fn(async (_queue, callback) => {
    consumerMocks.onMessage = callback;
  }),
  ack: mock.fn((message) => consumerMocks.acked.push(message)),
  nack: mock.fn((message, _all, requeue) => consumerMocks.nacked.push({ message, requeue })),
};

mock.module(new URL('../config/rabbitmq.js', import.meta.url).href, {
  exports: { getRabbitMQChannel: () => channel },
});
mock.module(new URL('../grpc/clients/notification.socket.client.js', import.meta.url).href, {
  exports: {
    sendNotification: async (...args) => {
      consumerMocks.sent.push(args);
      if (consumerMocks.failDelivery) throw new Error('chat service unavailable');
    },
  },
});

const { consumeAppointmentReminderEvents } = await import('../consumer/appointment-reminder.js');

const message = (data) => ({ content: Buffer.from(JSON.stringify(data)) });
const event = {
  event: 'appointment.reminder',
  data: {
    appointment_id: 'apt-1',
    patient_user_id: 11,
    doctor_user_id: 22,
    appointment_datetime: '2026-12-18T05:00:00.000Z',
  },
};

describe('appointment reminder event consumer', () => {
  it('declares and binds a durable queue, then notifies patient and doctor', async () => {
    await consumeAppointmentReminderEvents();
    const delivery = message(event);
    await consumerMocks.onMessage(delivery);

    assert.equal(channel.assertExchange.mock.callCount(), 1);
    assert.equal(channel.assertQueue.mock.callCount(), 1);
    assert.equal(channel.prefetch.mock.calls[0].arguments[0], 1);
    assert.deepEqual(
      consumerMocks.sent.map(([userId, , type]) => [userId, type]),
      [
        [11, 'AppointmentReminder'],
        [22, 'AppointmentReminder'],
      ],
    );
    assert.deepEqual(consumerMocks.acked, [delivery]);
  });

  it('acknowledges unrelated events without sending notifications', async () => {
    await consumeAppointmentReminderEvents();
    consumerMocks.acked.length = 0;
    consumerMocks.sent.length = 0;
    const delivery = message({ event: 'other.event', data: {} });
    await consumerMocks.onMessage(delivery);

    assert.deepEqual(consumerMocks.acked, [delivery]);
    assert.deepEqual(consumerMocks.sent, []);
  });

  it('requeues malformed events and notification delivery failures', async () => {
    await consumeAppointmentReminderEvents();
    consumerMocks.nacked.length = 0;
    const malformed = { content: Buffer.from('{') };
    consumerMocks.failDelivery = true;
    const failedDelivery = message(event);

    await consumerMocks.onMessage(malformed);
    await consumerMocks.onMessage(failedDelivery);

    assert.deepEqual(consumerMocks.nacked, [
      { message: malformed, requeue: true },
      { message: failedDelivery, requeue: true },
    ]);
    consumerMocks.failDelivery = false;
  });
});
