import { grpcErrorHandler } from '../../../../../shared/utils/grpcErrorHandler.js';
import {
  createDoctorAvailability,
  deleteAvailability,
  getPackageAvailability,
  updateAvailability,
} from '../../services/doctor.availability.js';
import { getUpcomingAppointments } from '../../services/doctor.appointments.js';

export const createDoctorAvailabilityHandler = async (call, callback) => {
  try {
    const { user_id: userId, ...availabilityData } = call.request;
    await createDoctorAvailability(availabilityData, userId);
    return callback(null, { status: 201, message: 'Doctor availability created successfully' });
  } catch (error) {
    return grpcErrorHandler(error, callback);
  }
};

export const deleteAvailabilityHandler = async (call, callback) => {
  try {
    const { id: availabilityId, user_id: userId } = call.request;
    await deleteAvailability(availabilityId, userId);
    return callback(null, { status: 204, message: 'Doctor availability deleted successfully' });
  } catch (error) {
    return grpcErrorHandler(error, callback);
  }
};

export const updateAvailabilityHandler = async (call, callback) => {
  try {
    const { id: availabilityId, user_id: userId, ...availabilityData } = call.request;
    await updateAvailability(availabilityId, availabilityData, userId);
    return callback(null, { status: 200, message: 'Doctor availability updated successfully' });
  } catch (error) {
    return grpcErrorHandler(error, callback);
  }
};

export const getPackageAvailabilityHandler = async (call, callback) => {
  try {
    const result = await getPackageAvailability(call.request);
    return callback(null, {
      status: 200,
      message: 'Package availability retrieved successfully',
      data: result.days,
      pagination: result.pagination,
      doctor_profile_id: result.doctorProfileId,
    });
  } catch (error) {
    return grpcErrorHandler(error, callback);
  }
};

export const getUpcomingAppointmentsHandler = async (call, callback) => {
  try {
    const result = await getUpcomingAppointments(call.request);
    return callback(null, {
      appointments: result,
    });
  } catch (error) {
    return grpcErrorHandler(error, callback);
  }
};
