import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

let userProfile;
let applicationRows;
let applicantInfo;
let reviewResult;
let createdApplication;

const applicationRepository = {
  addDoctorRole: mock.fn(async () => createdApplication),
  getDoctorRoleApplications: mock.fn(async () => ({ rows: [], count: 0 })),
  cancelRoleApplication: mock.fn(async () => undefined),
  updateDoctorRoleApplication: mock.fn(async () => reviewResult),
  getAllDoctorApplications: mock.fn(async () => ({
    rows: applicationRows,
    count: applicationRows.length,
  })),
  getDoctorApplicationByID: mock.fn(async () => null),
};
const doctorProfileRepository = {
  getDoctorProfile: mock.fn(async () => null),
};
const userClient = {
  getUserProfile: mock.fn(async () => userProfile),
  getUserInfoBatch: mock.fn(async () => applicantInfo),
  getUsersByRole: mock.fn(async () => []),
};
const notificationClient = {
  createNotification: mock.fn((_request, callback) => callback(null, { status: 200 })),
};
const appointmentRepository = {};

const serviceUrl = new URL('../services/doctor.service.js', import.meta.url);
mock.module(new URL('../repositories/doctor-application.repository.js', serviceUrl).href, {
  exports: applicationRepository,
});
mock.module(new URL('../repositories/doctor-profile.repository.js', serviceUrl).href, {
  exports: doctorProfileRepository,
});
mock.module(new URL('../grpc/clients/user.client.js', serviceUrl).href, {
  exports: userClient,
});
mock.module(new URL('../grpc/clients/notification.client.js', serviceUrl).href, {
  exports: { default: notificationClient },
});
mock.module(new URL('../repositories/appointment.repo.js', serviceUrl).href, {
  exports: { default: appointmentRepository },
});

const { applyDoctorRole, getAllDoctorApplications, reviewDoctorApplicationService } = await import(
  serviceUrl.href
);

beforeEach(() => {
  userProfile = { profile_exists: true };
  createdApplication = { id: 44, user_id: 25, kyc_status: 'PENDING' };
  applicationRows = [];
  applicantInfo = [];
  reviewResult = { id: 1, user_id: 25, kyc_status: 'APPROVED' };

  for (const fn of [
    applicationRepository.addDoctorRole,
    applicationRepository.getDoctorRoleApplications,
    applicationRepository.cancelRoleApplication,
    applicationRepository.getAllDoctorApplications,
    applicationRepository.updateDoctorRoleApplication,
    applicationRepository.getDoctorApplicationByID,
    doctorProfileRepository.getDoctorProfile,
    userClient.getUserProfile,
    userClient.getUserInfoBatch,
    userClient.getUsersByRole,
  ]) {
    fn.mock.resetCalls();
  }
});

describe('applyDoctorRole', () => {
  it('requires an existing user profile before creating an application', async () => {
    userProfile = { profile_exists: false };

    await assert.rejects(applyDoctorRole({ user_id: 25 }), {
      message: 'Profile Completion is required before applying for a doctor role',
    });

    assert.equal(applicationRepository.addDoctorRole.mock.callCount(), 0);
  });

  it('creates an application when the user profile exists', async () => {
    const application = { user_id: 25, license_number: 'LIC-25' };

    await applyDoctorRole(application);

    assert.deepEqual(applicationRepository.addDoctorRole.mock.calls[0].arguments[0], application);
  });
});

describe('getAllDoctorApplications', () => {
  it('adds applicant names using the User-service batch client', async () => {
    applicationRows = [
      { user_id: 25, toJSON: () => ({ id: 1, user_id: 25 }) },
      { user_id: 25, toJSON: () => ({ id: 2, user_id: 25 }) },
    ];
    applicantInfo = [{ user_id: 25, full_name: 'Taylor User' }];

    const result = await getAllDoctorApplications({ limit: 10, offset: 0 });

    assert.deepEqual(userClient.getUserInfoBatch.mock.calls[0].arguments[0], [25]);
    assert.deepEqual(result.rows, [
      { id: 1, user_id: 25, full_name: 'Taylor User' },
      { id: 2, user_id: 25, full_name: 'Taylor User' },
    ]);
    assert.equal(result.count, 2);
  });
});

describe('reviewDoctorApplicationService', () => {
  it('maps repository outcomes to review messages', async () => {
    assert.equal(
      await reviewDoctorApplicationService({ applicationId: 1 }),
      'Application Approved',
    );

    reviewResult = { id: 2, user_id: 25, kyc_status: 'REJECTED' };
    assert.equal(
      await reviewDoctorApplicationService({ applicationId: 2 }),
      'Application Rejected',
    );
  });
});
