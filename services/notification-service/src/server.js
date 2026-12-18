import './config/env.js';

import { startGrpcServer } from './grpc/server.js';
import { connectRabbitMQ } from './config/rabbitmq.js';
import { consumeWelcomeEmailEvents } from './consumer/welcom-email.js';
import { consumeAppointmentReminderEvents } from './consumer/appointment-reminder.js';
import startAppointmentReminderCron from './cron-jobs/appointmentReminder.cron.js';
import logger from '../../../shared/utils/logger.js';

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Start RabbitMQ connection
    await connectRabbitMQ();

    // Start RabbitMQ consumer
    await consumeWelcomeEmailEvents();
    await consumeAppointmentReminderEvents();

    await startAppointmentReminderCron();

    // Start gRPC server
    startGrpcServer(PORT);

    logger.info('Notification service started successfully');
  } catch (error) {
    logger.error('Notification service startup failed:', error);
    process.exit(1);
  }
};

startServer();
