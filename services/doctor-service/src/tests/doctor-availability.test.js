import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';

const doctorPackage = { id: 12, duration_minutes: 30, status: 'APPROVED' };
const doctorProfile = { id: 7 };
const doctorAvailabilityRepository = {
  createAvailability: mock.fn(async () => ({})),
  getAvailabilityDates: mock.fn(async () => []),
  getAvailabilitiesForDates: mock.fn(async () => []),
  getAppointmentsForDates: mock.fn(async () => []),
};
const doctorPackageRepository = {
  getDocotorPackageID: mock.fn(async () => doctorPackage.id),
  getDoctorPackageById: mock.fn(async () => doctorPackage),
  getDoctorPackageByProfileId: mock.fn(async () => doctorPackage),
};
const redisClient = {
  get: mock.fn(async () => null),
  setEx: mock.fn(async () => 'OK'),
};

const serviceUrl = new URL('../services/doctor.availability.js', import.meta.url);
mock.module(new URL('../repositories/doctor-availability.repository.js', serviceUrl).href, {
  exports: {
    default: doctorAvailabilityRepository,
    findAvailabilityByDate: async () => null,
    findOverlappingAvailability: async () => null,
  },
});
mock.module(new URL('../repositories/doctor-profile.repository.js', serviceUrl).href, {
  exports: { doctorProfileExists: async () => doctorProfile.id },
});
mock.module(new URL('../repositories/doctor.packages.js', serviceUrl).href, {
  exports: doctorPackageRepository,
});
mock.module(new URL('../config/redis.js', serviceUrl).href, {
  exports: { default: redisClient },
});

const { createDoctorAvailability, getPackageAvailability } = await import(serviceUrl.href);

const getNepalToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const addDays = (date, days) => {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
};

beforeEach(() => {
  for (const fn of [
    doctorAvailabilityRepository.createAvailability,
    doctorAvailabilityRepository.getAvailabilityDates,
    doctorAvailabilityRepository.getAvailabilitiesForDates,
    doctorAvailabilityRepository.getAppointmentsForDates,
    doctorPackageRepository.getDocotorPackageID,
    doctorPackageRepository.getDoctorPackageById,
    doctorPackageRepository.getDoctorPackageByProfileId,
    redisClient.get,
    redisClient.setEx,
  ]) {
    fn.mock.resetCalls();
  }
  doctorPackageRepository.getDoctorPackageById.mock.mockImplementation(async () => doctorPackage);
  doctorPackageRepository.getDocotorPackageID.mock.mockImplementation(async () => doctorPackage.id);
});

describe('createDoctorAvailability', () => {
  it('returns not found when the doctor has no package', async () => {
    doctorPackageRepository.getDocotorPackageID.mock.mockImplementation(async () => null);

    await assert.rejects(
      createDoctorAvailability(
        {
          doctor_package_id: doctorPackage.id,
          available_date: '2030-01-02',
          start_time: '09:00',
          end_time: '09:30',
        },
        42,
      ),
      { statusCode: 5, message: 'Doctor package not found' },
    );

    assert.equal(doctorAvailabilityRepository.createAvailability.mock.callCount(), 0);
  });
});

describe('getPackageAvailability', () => {
  it('returns a valid Redis cache entry without querying MySQL', async () => {
    const cached = { days: [], pagination: { total: 0 } };
    redisClient.get.mock.mockImplementation(async () => JSON.stringify(cached));
    const result = await getPackageAvailability({ doctor_package_id: 12, offset: 0, limit: 3 });
    assert.deepEqual(result, cached);
    assert.equal(doctorPackageRepository.getDoctorPackageById.mock.callCount(), 0);
  });

  it('falls back to MySQL when Redis read fails', async () => {
    redisClient.get.mock.mockImplementation(async () => {
      throw new Error('Redis unavailable');
    });
    await getPackageAvailability({ doctor_package_id: 12, offset: 0, limit: 1 });
    assert.equal(doctorPackageRepository.getDoctorPackageById.mock.callCount(), 1);
    assert.equal(doctorAvailabilityRepository.getAvailabilityDates.mock.callCount(), 1);
  });

  it('returns MySQL availability when writing the cache fails', async () => {
    redisClient.setEx.mock.mockImplementation(async () => {
      throw new Error('Redis write failed');
    });
    const result = await getPackageAvailability({ doctor_package_id: 12, offset: 0, limit: 1 });
    assert.ok(result.days);
    assert.equal(doctorAvailabilityRepository.getAvailabilityDates.mock.callCount(), 1);
  });

  it('preserves MySQL errors when the source-of-truth query fails', async () => {
    const databaseError = new Error('database unavailable');
    doctorAvailabilityRepository.getAvailabilityDates.mock.mockImplementation(async () => {
      throw databaseError;
    });
    await assert.rejects(
      getPackageAvailability({ doctor_package_id: 12, offset: 0, limit: 1 }),
      (error) => error === databaseError,
    );
  });

  it('returns calendar days in order, including empty days between availability dates', async () => {
    const today = getNepalToday();
    const thirdDay = addDays(today, 2);
    doctorAvailabilityRepository.getAvailabilityDates.mock.mockImplementation(async () => [
      { available_date: thirdDay },
    ]);

    const result = await getPackageAvailability({
      doctor_package_id: doctorPackage.id,
      user_id: 42,
      offset: 0,
      limit: 3,
    });

    assert.deepEqual(
      result.days.map(({ date, available }) => ({ date, available })),
      [
        { date: today, available: [] },
        { date: addDays(today, 1), available: [] },
        { date: thirdDay, available: [] },
      ],
    );
    assert.equal(result.pagination.total, 3);
    assert.equal(result.pagination.hasNextPage, false);
    assert.equal(result.pagination.hasPreviousPage, false);
    assert.deepEqual(doctorAvailabilityRepository.getAvailabilityDates.mock.calls[0].arguments, [
      doctorPackage.id,
    ]);
  });

  it('allows a doctor to query any package by its ID', async () => {
    doctorPackageRepository.getDoctorPackageById.mock.mockImplementation(async (id) => ({
      ...doctorPackage,
      id,
      status: 'PENDING',
    }));

    await getPackageAvailability({
      doctor_package_id: 99,
      user_id: 42,
      offset: 0,
      limit: 1,
    });

    assert.deepEqual(doctorPackageRepository.getDoctorPackageById.mock.calls[0].arguments, [99]);
    assert.deepEqual(
      doctorAvailabilityRepository.getAvailabilityDates.mock.calls[0].arguments,
      [99],
    );
  });

  it('requires a package ID for doctor requests', async () => {
    await assert.rejects(
      getPackageAvailability({
        doctor_package_id: 0,
        user_id: 42,
        offset: 0,
        limit: 1,
      }),
      { statusCode: 3 },
    );

    assert.equal(doctorPackageRepository.getDoctorPackageById.mock.callCount(), 0);
  });

  it('allows non-doctor roles to request a package by its ID', async () => {
    await getPackageAvailability({
      doctor_package_id: doctorPackage.id,
      user_id: 42,
      offset: 0,
      limit: 1,
    });

    assert.deepEqual(doctorPackageRepository.getDoctorPackageById.mock.calls[0].arguments, [
      doctorPackage.id,
    ]);
  });
});
