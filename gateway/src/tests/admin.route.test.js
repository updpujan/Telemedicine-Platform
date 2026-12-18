import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import {
  clients,
  loadApp,
  grpcReply,
  grpcFail,
  grpcError,
  requestOf,
  bearer,
  expiredBearer,
  wrongSecretBearer,
} from './helpers/setup.js';

const app = await loadApp();

const ADMIN = { userId: 99, role: 'ADMIN' };

// Every admin route must reject missing/invalid tokens and non-admin roles.
const adminRoutes = [
  { method: 'get', path: '/api/v1/admin/users' },
  { method: 'get', path: '/api/v1/admin/users/5' },
  { method: 'patch', path: '/api/v1/admin/users/5/status' },
  { method: 'get', path: '/api/v1/admin/user-deletion-requests' },
  { method: 'patch', path: '/api/v1/admin/user-deletion-requests/7' },
  { method: 'get', path: '/api/v1/admin/doctorRoleApplication' },
  { method: 'get', path: '/api/v1/admin/doctorRoleApplication/8' },
  { method: 'patch', path: '/api/v1/admin/doctorRoleApplication/8' },
  { method: 'get', path: '/api/v1/admin/doctor-packages' },
  { method: 'patch', path: '/api/v1/admin/doctor-packages/6/review' },
];

for (const { method, path } of adminRoutes) {
  describe(`${method.toUpperCase()} ${path} - access control`, () => {
    it('returns 401 when no token is sent', async () => {
      const res = await request(app)[method](path);

      assert.equal(res.status, 401);
      assert.equal(res.body.sucess, false);
      assert.equal(res.body.reason, 'Access Token Missing');
    });

    it('returns 401 when the Authorization header is not a Bearer token', async () => {
      const res = await request(app)[method](path).set('Authorization', 'Basic abc');

      assert.equal(res.status, 401);
      assert.equal(res.body.reason, 'Access Token Missing');
    });

    it('returns 401 for a token signed with the wrong secret', async () => {
      const res = await request(app)[method](path).set('Authorization', wrongSecretBearer(ADMIN));

      assert.equal(res.status, 401);
      assert.equal(res.body.reason, 'Invalid Token');
    });

    it('returns 401 for an expired token', async () => {
      const res = await request(app)[method](path).set('Authorization', expiredBearer(ADMIN));

      assert.equal(res.status, 401);
      assert.equal(res.body.reason.name, 'TokenExpiredError');
    });

    for (const role of ['PATIENT', 'DOCTOR']) {
      it(`returns 403 for a ${role} user`, async () => {
        const res = await request(app)[method](path).set('Authorization', bearer({ role }));

        assert.equal(res.status, 403);
        assert.equal(res.body.message, 'FORBIDDEN');
      });
    }
  });
}

describe('GET /api/v1/admin/users', () => {
  it('returns 200 with the list of users', async () => {
    const users = [
      { id: 1, email: 'a@example.com' },
      { id: 2, email: 'b@example.com' },
    ];
    const reply = { users, pagination: { total: 2, offset: 0, limit: 10 } };
    clients.user.getAllUsers = grpcReply(reply);

    const res = await request(app).get('/api/v1/admin/users').set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'Users retrieved successfully');
    assert.deepEqual(res.body.data, users);
    assert.deepEqual(res.body.pagination, reply.pagination);
    assert.deepEqual(requestOf(clients.user.getAllUsers), { offset: 0, limit: 10 });
  });

  it('passes offset and limit from the query string', async () => {
    clients.user.getAllUsers = grpcReply({ users: [] });

    await request(app)
      .get('/api/v1/admin/users?offset=20&limit=5')
      .set('Authorization', bearer(ADMIN));

    assert.deepEqual(requestOf(clients.user.getAllUsers), { offset: 20, limit: 5 });
  });

  it('returns 400 when limit is over 100', async () => {
    clients.user.getAllUsers = grpcReply({ users: [] });

    const res = await request(app)
      .get('/api/v1/admin/users?limit=101')
      .set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 400);
    assert.equal(clients.user.getAllUsers.mock.callCount(), 0);
  });

  it('returns 503 when admin-service is unavailable', async () => {
    clients.user.getAllUsers = grpcFail(grpcError(14, 'Service unavailable'));

    const res = await request(app).get('/api/v1/admin/users').set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 503);
    assert.equal(res.body.sucess, false);
    assert.equal(res.body.reason, 'Service unavailable');
  });
});

describe('GET /api/v1/admin/users/:id', () => {
  it('returns 200 with the user and sends the numeric id to admin-service', async () => {
    const user = { id: 5, email: 'a@example.com' };
    clients.user.getUserProfile = grpcReply(user);

    const res = await request(app).get('/api/v1/admin/users/5').set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'User profile retrieved successfully');
    assert.deepEqual(res.body.data, user);
    assert.deepEqual(requestOf(clients.user.getUserProfile), { user_id: 5 });
  });

  it('returns 400 for a non-numeric id', async () => {
    clients.user.getUserProfile = grpcReply({});

    const res = await request(app)
      .get('/api/v1/admin/users/abc')
      .set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 400);
    assert.equal(clients.user.getUserProfile.mock.callCount(), 0);
  });

  it('returns 404 when admin-service cannot find the user', async () => {
    clients.user.getUserProfile = grpcFail(grpcError(5, 'User not found'));

    const res = await request(app).get('/api/v1/admin/users/5').set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 404);
    assert.equal(res.body.reason, 'User not found');
  });
});

describe('PUT /api/v1/admin/users/:id', () => {
  it('does not expose profile updates to admins', async () => {
    clients.user.updateUserProfile = grpcReply({});

    const res = await request(app)
      .put('/api/v1/admin/users/5')
      .set('Authorization', bearer(ADMIN))
      .send({ first_name: 'Hari' });

    assert.equal(res.status, 404);
    assert.equal(clients.user.updateUserProfile.mock.callCount(), 0);
  });
});

describe('PATCH /api/v1/admin/users/:id/status', () => {
  it('returns 200 and sends only id and account_status to admin-service', async () => {
    const updated = { id: 5, account_status: 'SUSPENDED' };
    clients.user.updateUserStatus = grpcReply(updated);

    const res = await request(app)
      .patch('/api/v1/admin/users/5/status')
      .set('Authorization', bearer(ADMIN))
      .send({ account_status: 'SUSPENDED', role: 'ADMIN' });

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'User status updated successfully');
    assert.deepEqual(res.body.data, updated);
    assert.deepEqual(requestOf(clients.user.updateUserStatus), {
      user_id: 5,
      account_status: 'SUSPENDED',
    });
  });

  it('allows admins to reactivate a user', async () => {
    const updated = { id: 5, account_status: 'ACTIVE' };
    clients.user.updateUserStatus = grpcReply(updated);

    const res = await request(app)
      .patch('/api/v1/admin/users/5/status')
      .set('Authorization', bearer(ADMIN))
      .send({ account_status: 'ACTIVE' });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, updated);
    assert.deepEqual(requestOf(clients.user.updateUserStatus), {
      user_id: 5,
      account_status: 'ACTIVE',
    });
  });

  it('returns 400 when an admin tries to set INACTIVE', async () => {
    clients.user.updateUserStatus = grpcReply({});

    const res = await request(app)
      .patch('/api/v1/admin/users/5/status')
      .set('Authorization', bearer(ADMIN))
      .send({ account_status: 'INACTIVE' });

    assert.equal(res.status, 400);
    assert.equal(res.body.reason[0].field, 'body.account_status');
    assert.equal(clients.user.updateUserStatus.mock.callCount(), 0);
  });

  it('returns 404 when admin-service cannot find the user', async () => {
    clients.user.updateUserStatus = grpcFail(grpcError(5, 'User not found'));

    const res = await request(app)
      .patch('/api/v1/admin/users/5/status')
      .set('Authorization', bearer(ADMIN))
      .send({ account_status: 'SUSPENDED' });

    assert.equal(res.status, 404);
    assert.equal(res.body.reason, 'User not found');
  });
});

describe('GET /api/v1/admin/doctor-packages', () => {
  it('lists packages for review through the doctor service', async () => {
    const packages = [{ id: 6, status: 'PENDING' }];
    const pagination = { total: 1, offset: 0, limit: 10 };
    clients.doctorPackage.getDoctorPackages = grpcReply({
      status: 200,
      message: 'Doctor packages retrieved successfully',
      data: packages,
      pagination,
    });

    const res = await request(app)
      .get('/api/v1/admin/doctor-packages?status=PENDING')
      .set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, packages);
    assert.deepEqual(res.body.pagination, pagination);
    assert.deepEqual(requestOf(clients.doctorPackage.getDoctorPackages), {
      offset: 0,
      limit: 10,
      status: 'PENDING',
    });
  });
});

describe('PATCH /api/v1/admin/doctor-packages/:packageId/review', () => {
  it('reviews a package through the doctor service', async () => {
    const reviewedPackage = { id: 6, status: 'REJECTED' };
    clients.doctorPackage.reviewDoctorPackage = grpcReply({
      status: 200,
      message: 'Doctor package review completed',
      data: reviewedPackage,
    });

    const res = await request(app)
      .patch('/api/v1/admin/doctor-packages/6/review')
      .set('Authorization', bearer(ADMIN))
      .send({ status: 'REJECTED', rejection_reason: 'Needs more details' });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, reviewedPackage);
    assert.deepEqual(requestOf(clients.doctorPackage.reviewDoctorPackage), {
      package_id: 6,
      status: 'REJECTED',
      rejection_reason: 'Needs more details',
    });
  });
});

describe('GET /api/v1/admin/user-deletion-requests', () => {
  it('lists pending deletion requests with pagination', async () => {
    const reply = {
      requests: [{ id: 7, user_id: 5, status: 'PENDING' }],
      pagination: { total: 1, offset: 0, limit: 10 },
    };
    clients.user.getAccountDeletionRequests = grpcReply(reply);

    const res = await request(app)
      .get('/api/v1/admin/user-deletion-requests')
      .set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, reply.requests);
    assert.deepEqual(res.body.pagination, reply.pagination);
    assert.deepEqual(requestOf(clients.user.getAccountDeletionRequests), {
      offset: 0,
      limit: 10,
      status: 'PENDING',
    });
  });
});

describe('PATCH /api/v1/admin/user-deletion-requests/:requestId', () => {
  const URL = '/api/v1/admin/user-deletion-requests/7';
  const patch = (body) => request(app).patch(URL).set('Authorization', bearer(ADMIN)).send(body);

  it('approves a deletion request through the user service', async () => {
    const reply = { status: 'APPROVED', message: 'User account and associated data deleted' };
    clients.user.reviewAccountDeletion = grpcReply(reply);

    const res = await patch({ decision: 'APPROVED' });

    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, reply);
    assert.deepEqual(requestOf(clients.user.reviewAccountDeletion), {
      request_id: 7,
      admin_id: ADMIN.userId,
      decision: 'APPROVED',
      rejection_reason: '',
    });
  });

  it('requires a rejection reason', async () => {
    clients.user.reviewAccountDeletion = grpcReply({});

    const res = await patch({ decision: 'REJECTED' });

    assert.equal(res.status, 400);
    assert.equal(clients.user.reviewAccountDeletion.mock.callCount(), 0);
  });

  it('sends the reason when rejecting a request', async () => {
    clients.user.reviewAccountDeletion = grpcReply({
      status: 'REJECTED',
      message: 'Account deletion request rejected',
    });

    await patch({ decision: 'REJECTED', rejection_reason: 'Pending consultation exists' });

    assert.deepEqual(requestOf(clients.user.reviewAccountDeletion), {
      request_id: 7,
      admin_id: ADMIN.userId,
      decision: 'REJECTED',
      rejection_reason: 'Pending consultation exists',
    });
  });
});

describe('GET /api/v1/admin/doctorRoleApplication', () => {
  const URL = '/api/v1/admin/doctorRoleApplication';

  it('returns 200 with the applications and default paging', async () => {
    const reply = { applications: [{ id: 8 }], pagination: { total: 1, offset: 0, limit: 10 } };
    clients.doctor.getAllDoctorApplication = grpcReply(reply);

    const res = await request(app).get(URL).set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'Doctor applications retrieved successfully');
    assert.deepEqual(res.body.data, reply);
    assert.deepEqual(requestOf(clients.doctor.getAllDoctorApplication), {
      offset: 0,
      limit: 10,
      kyc_status: 'ALL',
    });
  });

  for (const kyc_status of ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']) {
    it(`forwards the ${kyc_status} filter to doctor-service with pagination`, async () => {
      clients.doctor.getAllDoctorApplication = grpcReply({ applications: [] });

      await request(app)
        .get(`${URL}?offset=20&limit=5&kyc_status=${kyc_status}`)
        .set('Authorization', bearer(ADMIN));

      assert.deepEqual(requestOf(clients.doctor.getAllDoctorApplication), {
        offset: 20,
        limit: 5,
        kyc_status,
      });
    });
  }

  it('rejects an unsupported kyc_status without calling doctor-service', async () => {
    clients.doctor.getAllDoctorApplication = grpcReply({ applications: [] });

    const res = await request(app)
      .get(`${URL}?kyc_status=UNKNOWN`)
      .set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 400);
    assert.equal(clients.doctor.getAllDoctorApplication.mock.callCount(), 0);
  });

  it('returns 503 when admin-service is unavailable', async () => {
    clients.doctor.getAllDoctorApplication = grpcFail(grpcError(14, 'Service unavailable'));

    const res = await request(app).get(URL).set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 503);
    assert.equal(res.body.reason, 'Service unavailable');
  });
});

describe('GET /api/v1/admin/doctorRoleApplication/:applicationId', () => {
  const URL = '/api/v1/admin/doctorRoleApplication/8';

  it('returns 200 with the application and sends the numeric id', async () => {
    const application = { id: 8, kyc_status: 'PENDING' };
    clients.doctor.getDoctorApplicationByID = grpcReply({ application });

    const res = await request(app).get(URL).set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'Doctor application retrieved successfully');
    assert.deepEqual(res.body.data, application);
    assert.deepEqual(requestOf(clients.doctor.getDoctorApplicationByID), { applicationId: 8 });
  });

  it('returns 400 for a non-numeric id', async () => {
    clients.doctor.getDoctorApplicationByID = grpcReply({});

    const res = await request(app)
      .get('/api/v1/admin/doctorRoleApplication/abc')
      .set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 400);
    assert.equal(clients.doctor.getDoctorApplicationByID.mock.callCount(), 0);
  });

  it('returns 404 when the application does not exist', async () => {
    clients.doctor.getDoctorApplicationByID = grpcFail(grpcError(5, 'Application not found'));

    const res = await request(app).get(URL).set('Authorization', bearer(ADMIN));

    assert.equal(res.status, 404);
    assert.equal(res.body.reason, 'Application not found');
  });
});

describe('PATCH /api/v1/admin/doctorRoleApplication/:applicationId', () => {
  const URL = '/api/v1/admin/doctorRoleApplication/8';
  const patch = (body) => request(app).patch(URL).set('Authorization', bearer(ADMIN)).send(body);

  it('returns 200 and sends the review to doctor-service', async () => {
    const reply = { status: 200, message: 'Application approved' };
    clients.doctor.reviewDoctorApplication = grpcReply(reply);

    const res = await patch({ kyc_status: 'APPROVED' });

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'Doctor application reviewed successfully');
    assert.deepEqual(res.body.data, reply);
    const sent = requestOf(clients.doctor.reviewDoctorApplication);
    assert.equal(sent.applicationId, 8);
    assert.equal(sent.kyc_status, 'APPROVED');
    assert.equal(sent.rejection_reason, '');
  });

  it('sends the reviewing admin as user_id', async () => {
    clients.doctor.reviewDoctorApplication = grpcReply({});

    await patch({ kyc_status: 'APPROVED' });

    assert.equal(requestOf(clients.doctor.reviewDoctorApplication).user_id, ADMIN.userId);
  });

  it('passes the rejection reason through', async () => {
    clients.doctor.reviewDoctorApplication = grpcReply({});

    await patch({ kyc_status: 'REJECTED', rejection_reason: 'License expired' });

    assert.equal(
      requestOf(clients.doctor.reviewDoctorApplication).rejection_reason,
      'License expired',
    );
  });

  it('returns 400 for an unknown kyc_status without calling doctor-service', async () => {
    clients.doctor.reviewDoctorApplication = grpcReply({});

    const res = await patch({ kyc_status: 'PENDING' });

    assert.equal(res.status, 400);
    assert.equal(res.body.reason[0].message, 'Action must be APPROVED or REJECTED');
    assert.equal(clients.doctor.reviewDoctorApplication.mock.callCount(), 0);
  });

  it('returns 409 when doctor-service reports a conflict', async () => {
    clients.doctor.reviewDoctorApplication = grpcFail(grpcError(6, 'Application already reviewed'));

    const res = await patch({ kyc_status: 'APPROVED' });

    assert.equal(res.status, 409);
    assert.equal(res.body.reason, 'Application already reviewed');
  });
});
