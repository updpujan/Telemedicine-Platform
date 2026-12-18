import { getRabbitMQChannel } from '../config/rabbitmq.js';
import { sendWelcomeEmail } from '../services/emailService.js';
import logger from '../../../../shared/utils/logger.js';
import { routeFailedMessage, setupRetryTopology } from './retry.js';

const EXCHANGE_NAME = 'telemedicine.events';
const QUEUE_NAME = 'notification.welcome-email';
const ROUTING_KEY = 'user.registered';

export const consumeWelcomeEmailEvents = async () => {
  const channel = getRabbitMQChannel();

  await channel.assertExchange(EXCHANGE_NAME, 'direct', {
    durable: true,
  });

  await channel.assertQueue(QUEUE_NAME, {
    durable: true,
  });

  await channel.bindQueue(QUEUE_NAME, EXCHANGE_NAME, ROUTING_KEY);
  await setupRetryTopology(channel, QUEUE_NAME, ROUTING_KEY);

  // Process one unacknowledged message at a time.
  await channel.prefetch(1);

  await channel.consume(
    QUEUE_NAME,
    async (message) => {
      if (!message) return;

      try {
        const event = JSON.parse(message.content.toString());

        logger.info('Received welcome email event', { event: event.event });

        if (
          event.event !== 'user.registered' ||
          !event.data ||
          !event.data.firstName ||
          !event.data.email
        ) {
          await routeFailedMessage(channel, message, ROUTING_KEY, true);
          return;
        }
        const { firstName, email } = event.data;
        await sendWelcomeEmail({ firstName, email });

        // Acknowledge only after successful processing.
        channel.ack(message);
      } catch (error) {
        logger.error('Failed to process welcome email event', { error: error.message });

        try {
          const disposition = await routeFailedMessage(
            channel,
            message,
            ROUTING_KEY,
            error instanceof SyntaxError,
          );
          logger.warn('Welcome email event processing failed', { disposition });
        } catch {
          logger.error('Failed to route welcome email event for retry');
        }
      }
    },
    {
      noAck: false,
    },
  );

  logger.info(`Consuming messages from ${QUEUE_NAME}`);
};
