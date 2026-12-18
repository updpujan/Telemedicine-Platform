import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const channel = {
  assertExchange: mock.fn(async () => undefined),
  publish: mock.fn(),
  waitForConfirms: mock.fn(async () => undefined),
};

mock.module(new URL('../config/rabbitmq.js', import.meta.url).href, {
  exports: { getRabbitMQChannel: () => channel },
});

const { publishUserRegistered } = await import('../events/user.publisher.js');

describe('publishUserRegistered', () => {
  it('publishes a durable user.registered event and awaits broker confirmation', async () => {
    assert.equal(
      await publishUserRegistered({ userId: 17, firstName: 'Asha', email: 'asha@example.com' }),
      true,
    );

    assert.equal(channel.assertExchange.mock.callCount(), 1);
    assert.equal(channel.waitForConfirms.mock.callCount(), 1);
    const [exchange, routingKey, buffer, options] = channel.publish.mock.calls[0].arguments;
    const event = JSON.parse(buffer.toString());
    assert.equal(exchange, 'telemedicine.events');
    assert.equal(routingKey, 'user.registered');
    assert.deepEqual(event.data, {
      userId: 17,
      firstName: 'Asha',
      email: 'asha@example.com',
    });
    assert.equal(options.persistent, true);
    assert.equal(options.messageId, 'user.registered:17');
    assert.equal(typeof event.timestamp, 'string');
  });

  it('propagates publisher confirmation failures with their cause', async () => {
    const brokerError = new Error('broker confirmation failed');
    channel.waitForConfirms.mock.mockImplementationOnce(async () => {
      throw brokerError;
    });

    await assert.rejects(publishUserRegistered({ userId: 18 }), (error) => {
      assert.match(error.message, /Failed to publish user registration event/);
      assert.equal(error.cause, brokerError);
      return true;
    });
  });
});
