import { getRabbitMQChannel } from '../config/rabbitmq.js';
import { sendNotification } from '../grpc/clients/notification.socket.client.js';
import logger from '../../../../shared/utils/logger.js';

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

  await channel.prefetch(1);

  await channel.consume(
    QUEUE_NAME,
    async (message) => {
      if (!message) return;

      try {
        const event = JSON.parse(message.content.toString());

        if (event.event !== 'appointment.reminder') {
          channel.ack(message);
          return;
        }

        const { appointment_id, patient_user_id, doctor_user_id, appointment_datetime } =
          event.data;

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

        channel.nack(message, false, true);
      }
    },
    { noAck: false },
  );

  logger.info(`Consuming messages from ${QUEUE_NAME}`);
};
