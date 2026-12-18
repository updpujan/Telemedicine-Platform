import { getPackageAvailability } from '../grpc/clients/doctorAvailiability.client.js';
import appointmentRepository from '../repository/appointment.repo.js';
import { AppError } from '../../../../shared/utils/AppError.js';
import { UserProfile } from '../models/index.js';
import { initiatePayment } from '../grpc/clients/payment.client.js';
import logger from '../../../../shared/utils/logger.js';

export const bookAppointment = async ({
  patient_id: patientUserId,
  package_id,
  appointment_date,
  start_time,
  end_time,
  reason,
}) => {
  try {
    const patientProfile = await UserProfile.findOne({
      where: { user_id: patientUserId },
      attributes: ['id'],
    });

    if (!patientProfile) {
      logger.warn('Appointment booking failed: patient profile not found', {
        patientUserId,
      });

      throw new AppError(5, 'Patient profile not found. Create your profile first');
    }

    // Fetch current availability from Doctor Service.
    const { days, doctorProfileId } = await getPackageAvailability({
      doctorPackageId: package_id,
      offset: 0,
      limit: 100,
    });

    // Find the requested date.
    const day = days.find((d) => d.date === appointment_date);

    if (!day) {
      logger.warn('Appointment booking failed: no availability for requested date', {
        patientUserId,
        package_id,
        appointment_date,
      });

      throw new AppError(5, 'No availability found for this date');
    }

    // Verify the requested time matches a package-duration slot.
    const isAvailableInDoctorService = day.available.some(
      (slot) => slot.start_time === start_time && slot.end_time === end_time,
    );

    if (!isAvailableInDoctorService) {
      logger.warn('Appointment booking failed: requested slot is unavailable', {
        patientUserId,
        package_id,
        appointment_date,
        start_time,
        end_time,
      });

      throw new AppError(9, 'This slot is not available');
    }

    // Reserve the slot under the repository's doctor-row lock.
    const appointment = await appointmentRepository.createAppointmentWithHold({
      patient_id: patientProfile.id,
      doctor_id: doctorProfileId,
      package_id,
      appointment_date,
      start_time,
      end_time,
      reason,
    });

    if (!appointment) {
      logger.warn('Appointment booking failed: slot already reserved or booked', {
        patientUserId,
        package_id,
        appointment_date,
        start_time,
        end_time,
      });

      throw new AppError(9, 'This appointment slot has already been reserved or booked');
    }

    logger.info('Temporary appointment reservation created', {
      appointmentId: appointment.id,
      patientUserId,
      doctorProfileId,
      package_id,
    });

    const payment_response = await initiatePayment(appointment.id, patientUserId);

    const link = payment_response.data?.payment_url;

    logger.info('Appointment payment initiated', {
      appointmentId: appointment.id,
      patientUserId,
    });

    const appointmentData = appointment.toJSON();

    return {
      ...appointmentData,
      paymentLink: link,
    };
  } catch (error) {
    logger.error('Appointment booking process failed', {
      patientUserId,
      package_id,
      appointment_date,
      message: error.message,
    });

    throw error;
  }
};
