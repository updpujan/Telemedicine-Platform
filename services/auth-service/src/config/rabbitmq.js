import amqp from 'amqplib';
import logger from '../../../../shared/utils/logger.js';

let connection;
let channel;

export const connectRabbitMQ = async () => {
  try {
    connection = await amqp.connect(process.env.RABBITMQ_URL);

    channel = await connection.createConfirmChannel();

    connection.on('error', (error) => {
      logger.error('RabbitMQ connection error', { error: error.message });
    });

    connection.on('close', () => {
      logger.warn('RabbitMQ connection closed');
      connection = null;
      channel = null;
    });

    logger.info('RabbitMQ connected successfully');

    return channel;
  } catch (error) {
    logger.error('RabbitMQ connection failed', { error: error.message });
    throw error;
  }
};

export const getRabbitMQChannel = () => {
  if (!channel) {
    throw new Error('RabbitMQ channel is not initialized');
  }

  return channel;
};

export const closeRabbitMQ = async () => {
  try {
    if (channel) await channel.close();
    if (connection) await connection.close();

    channel = null;
    connection = null;

    logger.info('RabbitMQ connection closed successfully');
  } catch (error) {
    logger.error('Error closing RabbitMQ connection', { error: error.message });
    throw error;
  }
};
