import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const channel = {
  assertExchange: mock.fn(async () => undefined),
  publish: mock.fn(() => true),
  waitForConfirms: mock.fn(async () => undefined),
};

mock.module(new URL('../config/rabbitmq.js', import.meta.url).href, {
  exports: { getRabbitMQChannel: () => channel },
});

const { publishAppointmentReminderEvent } =
  await import('../events/appointment-reminder.publisher.js');

const reminder = {
  appointment_id: 'apt-7',
  patient_user_id: 11,
  doctor_user_id: 22,
  appointment_datetime: '2026-12-18T05:00:00.000Z',
  reminder_type: 'TEN_MINUTE',
};

describe('publishAppointmentReminderEvent', () => {
  it('publishes a durable event and waits for RabbitMQ confirmation', async () => {
    assert.equal(await publishAppointmentReminderEvent(reminder), true);

    assert.deepEqual(channel.assertExchange.mock.calls[0].arguments, [
      'telemedicine.events',
      'direct',
      { durable: true },
    ]);
    const [exchange, routingKey, buffer, options] = channel.publish.mock.calls[0].arguments;
    const event = JSON.parse(buffer.toString());
    assert.equal(exchange, 'telemedicine.events');
    assert.equal(routingKey, 'appointment.reminder');
    assert.equal(event.event, 'appointment.reminder');
    assert.deepEqual(event.data, reminder);
    assert.equal(options.persistent, true);
    assert.equal(options.contentType, 'application/json');
    assert.equal(options.messageId, 'appointment.reminder:apt-7:TEN_MINUTE');
    assert.equal(typeof event.timestamp, 'string');
    assert.equal(channel.waitForConfirms.mock.callCount(), 1);
  });

  it('rejects with the broker error as cause when confirmation fails', async () => {
    const brokerError = new Error('confirm failed');
    channel.waitForConfirms.mock.mockImplementationOnce(async () => {
      throw brokerError;
    });

    await assert.rejects(publishAppointmentReminderEvent(reminder), (error) => {
      assert.match(error.message, /Failed to publish appointment reminder/);
      assert.equal(error.cause, brokerError);
      return true;
    });
  });
});
