import { publishAppointmentReminderEvent } from '../events/appointment-reminder.publisher.js';
import logger from '../../../../shared/utils/logger.js';

const appointmentReminders = new Map();

export const syncAppointments = (appointments) => {
  const incomingIds = new Set(appointments.map((appointment) => appointment.appointment_id));

  // Remove appointments that are no longer returned.
  for (const appointmentId of appointmentReminders.keys()) {
    if (!incomingIds.has(appointmentId)) {
      appointmentReminders.delete(appointmentId);
    }
  }

  // Add new appointments and update existing ones.
  for (const appointment of appointments) {
    const existing = appointmentReminders.get(appointment.appointment_id);

    if (existing) {
      existing.appointment = appointment;
    } else {
      appointmentReminders.set(appointment.appointment_id, {
        appointment,
        reminders: {
          tenMinute: false,
        },
      });
    }
  }
};

// Get reminders that need to be published.
export const getPendingAppointmentReminders = () => {
  const now = Date.now();
  const pendingReminders = [];

  for (const [appointmentId, data] of appointmentReminders) {
    const { appointment, reminders } = data;

    const appointmentTime = new Date(appointment.appointment_datetime).getTime();

    const remainingTime = appointmentTime - now;

    const tenMinutes = 10 * 60 * 1000;

    if (remainingTime > 0 && remainingTime <= tenMinutes && !reminders.tenMinute) {
      pendingReminders.push({
        appointment_id: appointmentId,
        patient_user_id: appointment.patient_user_id,
        doctor_user_id: appointment.doctor_user_id,
        appointment_datetime: appointment.appointment_datetime,
        reminder_type: 'TEN_MINUTE',
      });
    }
  }

  return pendingReminders;
};

// Publish pending reminders and update their status.
export const publishPendingAppointmentReminders = async () => {
  const pendingReminders = getPendingAppointmentReminders();

  for (const reminder of pendingReminders) {
    try {
      await publishAppointmentReminderEvent(reminder);

      // Mark as published only after RabbitMQ confirms.
      const appointmentData = appointmentReminders.get(reminder.appointment_id);

      if (appointmentData) {
        appointmentData.reminders.tenMinute = true;
      }
    } catch (error) {
      logger.error(`Failed to publish reminder for appointment ${reminder.appointment_id}`, {
        error: error.message,
      });
    }
  }
};
