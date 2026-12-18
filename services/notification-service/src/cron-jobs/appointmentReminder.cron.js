import cron from 'node-cron';
import logger from '../../../../shared/utils/logger.js';
import { getUpcomingAppointments } from '../grpc/clients/appointment.client.js';
import {
  syncAppointments,
  publishPendingAppointmentReminders,
} from '../services/manageUpcommingAppointments.js';
import logger from '../../../../shared/utils/logger.js';

let isRunning = false;
const startAppointmentReminderCron = async () => {
  cron.schedule('* * * * *', async () => {
    if (isRunning) return;

    isRunning = true;

    try {
      const now = new Date();

      const request = {
        from_datetime: now.toISOString(),
        to_datetime: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
      };

      const response = await getUpcomingAppointments(request);

      // Synchronize the Map.
      syncAppointments(response.appointments);

      // Publish only reminders that haven't been published.
      await publishPendingAppointmentReminders();
    } catch (error) {
      logger.error('Appointment reminder cron failed', { error: error.message });
    } finally {
      isRunning = false;
    }
  });
};
export default startAppointmentReminderCron;
