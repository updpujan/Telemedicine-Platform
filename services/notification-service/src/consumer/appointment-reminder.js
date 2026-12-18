import { getRabbitMQChannel } from '../config/rabbitmq.js';
import { sendNotification } from '../grpc/clients/notification.socket.client.js';
import logger from '../../../../shared/utils/logger.js';
import { routeFailedMessage, setupRetryTopology } from './retry.js';

const EXCHANGE_NAME = 'telemedicine.events';
const QUEUE_NAME = 'notification.appointment-reminder';
const ROUTING_KEY = 'appointment.reminder';

export const consumeAppointmentReminderEvents = async () => {
  const channel = getRabbitMQChannel();

  await channel.assertExchange(EXCHANGE_NAME, 'direct', {
    durable: true,
  });

  await channel.assertQueue(QUEUE_NAME, {
    durable: true,
  });

  await channel.bindQueue(QUEUE_NAME, EXCHANGE_NAME, ROUTING_KEY);
  await setupRetryTopology(channel, QUEUE_NAME, ROUTING_KEY);

  await channel.prefetch(1);

  await channel.consume(
    QUEUE_NAME,
    async (message) => {
      if (!message) return;

      try {
        const event = JSON.parse(message.content.toString());

        if (event.event !== 'appointment.reminder') {
          await routeFailedMessage(channel, message, ROUTING_KEY, true);
          return;
        }

        const { patient_user_id, doctor_user_id, appointment_datetime } = event.data;
        if (!patient_user_id || !doctor_user_id || !appointment_datetime) {
          await routeFailedMessage(channel, message, QUEUE_NAME, ROUTING_KEY, true);
          return;
        }

        // Extract the appointment start time.
        const startTime = new Date(appointment_datetime).toLocaleTimeString('en-NP', {
          timeZone: 'Asia/Kathmandu',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });

        const title = `Your appointment starts at ${startTime}`;

        // Send notification to the patient.
        await sendNotification(patient_user_id, title, 'AppointmentReminder');

        // Send notification to the doctor.
        await sendNotification(doctor_user_id, title, 'AppointmentReminder');

        channel.ack(message);
      } catch (error) {
        logger.error('Failed to process appointment reminder', { error: error.message });

        try {
          const disposition = await routeFailedMessage(
            channel,
            message,
            ROUTING_KEY,
            error instanceof SyntaxError,
          );
          logger.warn('Appointment reminder processing failed', { disposition });
        } catch {
          logger.error('Failed to route appointment reminder for retry');
        }
      }
    },
    { noAck: false },
  );

  logger.info(`Consuming messages from ${QUEUE_NAME}`);
};
