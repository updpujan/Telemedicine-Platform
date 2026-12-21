import { QueryTypes } from 'sequelize';
import sequelize from '../../../../shared/config/database.js';

const toKathmanduDateTime = (value) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(new Date(value))
    .reduce((result, part) => {
      if (part.type !== 'literal') result[part.type] = part.value;
      return result;
    }, {});

  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
};

const getUpcomingAppointments = async ({ from_datetime, to_datetime }) => {
  const fromKathmandu = toKathmanduDateTime(from_datetime);
  const toKathmandu = toKathmanduDateTime(to_datetime);

  // Find confirmed appointments in the requested time range.
  const appointments = await sequelize.query(
    `
        SELECT
          id,
          patient_id,
          doctor_id,
          appointment_date,
          start_time,
          status
        FROM appointments
        WHERE status = 'CONFIRMED'
          AND TIMESTAMP(appointment_date, start_time)
            BETWEEN :from_datetime AND :to_datetime
        ORDER BY appointment_date ASC, start_time ASC
      `,
    {
      replacements: {
        from_datetime: fromKathmandu,
        to_datetime: toKathmandu,
      },
      type: QueryTypes.SELECT,
    },
  );

  if (!appointments.length) {
    return [];
  }

  // Keep appointments with a scheduled chat room.
  const appointmentIds = appointments.map((appointment) => appointment.id);

  const scheduledChatRooms = await sequelize.query(
    `
        SELECT appointment_id
        FROM chat_rooms
        WHERE appointment_id IN (:appointmentIds)
          AND status = 'SCHEDULED'
      `,
    {
      replacements: { appointmentIds },
      type: QueryTypes.SELECT,
    },
  );

  if (!scheduledChatRooms.length) {
    return [];
  }

  const scheduledAppointmentIds = new Set(
    scheduledChatRooms.map((room) => Number(room.appointment_id)),
  );

  const filteredAppointments = appointments.filter((appointment) =>
    scheduledAppointmentIds.has(Number(appointment.id)),
  );

  // Resolve patient and doctor user IDs.
  const result = await Promise.all(
    filteredAppointments.map(async (appointment) => {
      const [patient] = await sequelize.query(
        `
            SELECT user_id
            FROM patient_profiles
            WHERE id = :patientId
            LIMIT 1
          `,
        {
          replacements: {
            patientId: appointment.patient_id,
          },
          type: QueryTypes.SELECT,
        },
      );

      const [doctor] = await sequelize.query(
        `
            SELECT user_id
            FROM doctor_profiles
            WHERE id = :doctorId
            LIMIT 1
          `,
        {
          replacements: {
            doctorId: appointment.doctor_id,
          },
          type: QueryTypes.SELECT,
        },
      );

      // Skip appointments with missing profiles.
      if (!patient || !doctor) {
        return null;
      }

      return {
        appointment_id: appointment.id,
        patient_user_id: patient.user_id,
        doctor_user_id: doctor.user_id,
        appointment_datetime: `${appointment.appointment_date} ${appointment.start_time}`,
        status: appointment.status,
      };
    }),
  );

  const appointmentsWithUsers = result.filter(Boolean);
  return appointmentsWithUsers;
};

export default getUpcomingAppointments;
