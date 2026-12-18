const RETRY_EXCHANGE = 'telemedicine.events.retry';
const DEAD_EXCHANGE = 'telemedicine.events.dead';

export const MAX_RETRY_ATTEMPTS = Number.parseInt(process.env.RABBITMQ_MAX_RETRIES || '5', 10);
const RETRY_DELAY_MS = Number.parseInt(process.env.RABBITMQ_RETRY_DELAY_MS || '5000', 10);

export const setupRetryTopology = async (channel, queueName, routingKey) => {
  const retryQueue = `${queueName}.retry`;
  const deadQueue = `${queueName}.dead`;
  await channel.assertExchange(RETRY_EXCHANGE, 'direct', { durable: true });
  await channel.assertExchange(DEAD_EXCHANGE, 'direct', { durable: true });
  await channel.assertQueue(retryQueue, {
    durable: true,
    messageTtl: RETRY_DELAY_MS,
    deadLetterExchange: 'telemedicine.events',
    deadLetterRoutingKey: routingKey,
  });
  await channel.bindQueue(retryQueue, RETRY_EXCHANGE, routingKey);
  await channel.assertQueue(deadQueue, { durable: true });
  await channel.bindQueue(deadQueue, DEAD_EXCHANGE, `${routingKey}.dead`);
};

export const routeFailedMessage = async (channel, message, routingKey, permanent = false) => {
  const retries = Number(message.properties.headers?.['x-retry-count'] || 0);
  const exhausted = retries >= MAX_RETRY_ATTEMPTS;
  const deadLetter = permanent || exhausted;
  const headers = { ...message.properties.headers };
  if (!deadLetter) headers['x-retry-count'] = retries + 1;

  try {
    channel.publish(
      deadLetter ? DEAD_EXCHANGE : RETRY_EXCHANGE,
      deadLetter ? `${routingKey}.dead` : routingKey,
      message.content,
      {
        persistent: true,
        contentType: message.properties.contentType,
        headers,
        messageId: message.properties.messageId,
      },
    );
    await channel.waitForConfirms();
    channel.ack(message);
    return deadLetter ? 'dead' : 'retry';
  } catch (error) {
    channel.nack(message, false, true);
    throw error;
  }
};
