import { getRabbitMQChannel } from '../config/rabbitmq.js';

const EXCHANGE_NAME = 'telemedicine.events';
const ROUTING_KEY = 'appointment.reminder';

export const publishAppointmentReminderEvent = async (reminder) => {
  const channel = getRabbitMQChannel();
  const event = {
    event: 'appointment.reminder',
    data: reminder,
    timestamp: new Date().toISOString(),
  };

  try {
    await channel.assertExchange(EXCHANGE_NAME, 'direct', {
      durable: true,
    });

    channel.publish(EXCHANGE_NAME, ROUTING_KEY, Buffer.from(JSON.stringify(event)), {
      persistent: true,
      contentType: 'application/json',
      messageId: `${event.event}:${reminder.appointment_id}:${reminder.reminder_type}`,
      timestamp: Date.now(),
    });

    await channel.waitForConfirms();

    return true;
  } catch (error) {
    throw new Error(`Failed to publish appointment reminder: ${error.message}`, { cause: error });
  }
};
