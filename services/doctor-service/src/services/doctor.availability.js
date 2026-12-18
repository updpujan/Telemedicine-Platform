import redisClient from '../config/redis.js';
import { AppError } from '../../../../shared/utils/AppError.js';
import logger from '../../../../shared/utils/logger.js';

import { doctorProfileExists } from '../repositories/doctor-profile.repository.js';
import { getDocotorPackageID, getDoctorPackageById } from '../repositories/doctor.packages.js';

import {
  findAvailabilityByDate,
  findOverlappingAvailability,
} from '../repositories/doctor-availability.repository.js';

import DoctorAvailabilityRepository from '../repositories/doctor-availability.repository.js';

import {
  buildPackageAvailabilityPage,
  getAvailabilityDatePage,
} from '../utils/availability-slots.js';

import { invalidateAvailibilityCache } from '../utils/availiability-cache.js';

const safelyInvalidateAvailabilityCache = async (packageId) => {
  try {
    await invalidateAvailibilityCache(packageId);
  } catch (error) {
    logger.warn('Availability cache invalidation failed', {
      packageId,
      error: error.message,
    });
  }
};

export const createDoctorAvailability = async (availabilityData, userId) => {
  const doctorProfileId = await doctorProfileExists(userId);

  if (!doctorProfileId) {
    throw new AppError(5, 'Doctor profile not found');
  }

  const doctorPackageId = await getDocotorPackageID(doctorProfileId);

  if (!doctorPackageId) {
    throw new AppError(5, 'Doctor package not found');
  }

  if (doctorPackageId != availabilityData.doctor_package_id) {
    throw new AppError(9, 'Doctor package does not belong to the doctor');
  }

  const existingDate = await findAvailabilityByDate({
    doctorProfileId,
    availableDate: availabilityData.available_date,
  });

  if (existingDate) {
    const overlappingAvailability = await findOverlappingAvailability({
      doctorProfileId,
      availableDate: availabilityData.available_date,
      startTime: availabilityData.start_time,
      endTime: availabilityData.end_time,
    });

    if (overlappingAvailability) {
      throw new AppError(6, 'This time overlaps with an existing availability');
    }
  }

  const response = await DoctorAvailabilityRepository.createAvailability({
    ...availabilityData,
    doctor_profile_id: doctorProfileId,
    status: 'AVAILABLE',
  });

  if (!response) {
    throw new AppError(9, 'Failed to create doctor availability');
  }

  await safelyInvalidateAvailabilityCache(doctorPackageId);

  logger.info('Doctor availability created successfully', {
    userId,
    doctorProfileId,
    doctorPackageId,
    availabilityId: response.id,
  });

  return response;
};

export const deleteAvailability = async (availabilityId, userId) => {
  const doctorProfileId = await doctorProfileExists(userId);

  if (!doctorProfileId) {
    throw new AppError(5, 'Doctor profile not found');
  }

  const availability = await DoctorAvailabilityRepository.getAvailabilityById(
    availabilityId,
    doctorProfileId,
  );

  if (!availability) {
    throw new AppError(5, 'Doctor availability not found');
  }

  const response = await DoctorAvailabilityRepository.deleteAvailability(
    availabilityId,
    doctorProfileId,
  );

  if (!response) {
    throw new AppError(9, 'Failed to delete doctor availability');
  }

  await safelyInvalidateAvailabilityCache(availability.doctor_package_id);

  logger.info('Doctor availability deleted successfully', {
    userId,
    doctorProfileId,
    availabilityId,
  });

  return response;
};

export const updateAvailability = async (availabilityId, availabilityData, userId) => {
  const doctorProfileId = await doctorProfileExists(userId);

  if (!doctorProfileId) {
    throw new AppError(5, 'Doctor profile not found');
  }

  const availability = await DoctorAvailabilityRepository.getAvailabilityById(
    availabilityId,
    doctorProfileId,
  );

  if (!availability) {
    throw new AppError(5, 'Doctor availability not found');
  }

  const existingDate = await findAvailabilityByDate({
    doctorProfileId,
    availableDate: availabilityData.available_date,
  });

  if (existingDate) {
    const overlappingAvailability = await findOverlappingAvailability({
      doctorProfileId,
      availableDate: availabilityData.available_date,
      startTime: availabilityData.start_time,
      endTime: availabilityData.end_time,
      excludeAvailabilityId: availabilityId,
    });

    if (overlappingAvailability) {
      throw new AppError(6, 'This time overlaps with an existing availability');
    }
  }

  const response = await DoctorAvailabilityRepository.updateAvailability(
    availabilityId,
    availabilityData,
    doctorProfileId,
  );

  if (!response) {
    throw new AppError(9, 'Failed to update doctor availability');
  }

  await safelyInvalidateAvailabilityCache(availability.doctor_package_id);

  if (
    availabilityData.doctor_package_id &&
    Number(availabilityData.doctor_package_id) !== Number(availability.doctor_package_id)
  ) {
    await safelyInvalidateAvailabilityCache(availabilityData.doctor_package_id);
  }

  logger.info('Doctor availability updated successfully', {
    userId,
    doctorProfileId,
    availabilityId,
  });

  return response;
};

export const getPackageAvailability = async ({
  doctor_package_id: requestedPackageId,
  offset,
  limit,
}) => {
  if (!Number.isInteger(Number(requestedPackageId)) || Number(requestedPackageId) <= 0) {
    throw new AppError(3, 'doctor_package_id is required');
  }

  const packageId = Number(requestedPackageId);

  const cacheKey = `availability:package:${packageId}:offset:${offset}:limit:${limit}`;

  try {
    const cachedAvailability = await redisClient.get(cacheKey);
    if (cachedAvailability) {
      const availability = JSON.parse(cachedAvailability);
      logger.info('Availability cache hit', { packageId, offset, limit });
      return availability;
    }
  } catch (error) {
    logger.warn('Availability cache read failed; querying MySQL', {
      packageId,
      error: error.message,
    });
  }

  logger.info('Availability cache miss', {
    packageId,
    offset,
    limit,
  });

  const doctorPackage = await getDoctorPackageById(requestedPackageId);

  if (!doctorPackage) {
    throw new AppError(5, 'Doctor package not found');
  }

  const availabilityDates = await DoctorAvailabilityRepository.getAvailabilityDates(
    doctorPackage.id,
  );

  const page = getAvailabilityDatePage({
    availabilityDates,
    offset,
    limit,
  });

  const [availabilities, appointments] = page.dates.length
    ? await Promise.all([
        DoctorAvailabilityRepository.getAvailabilitiesForDates(doctorPackage.id, page.dates),
        DoctorAvailabilityRepository.getAppointmentsForDates(doctorPackage.id, page.dates),
      ])
    : [[], []];

  const response = {
    ...buildPackageAvailabilityPage({
      page,
      availabilities,
      appointments,
      durationMinutes: doctorPackage.duration_minutes,
    }),
    doctorProfileId: doctorPackage.doctor_profile_id,
  };

  try {
    await redisClient.setEx(cacheKey, 3600, JSON.stringify(response));
  } catch (error) {
    logger.warn('Availability cache write failed', { packageId, error: error.message });
  }

  logger.info('Package availability retrieved and cached successfully', {
    packageId,
    dateCount: page.dates.length,
    availabilityCount: availabilities.length,
  });

  return response;
};
