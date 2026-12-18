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
  wrongSecretBearer,
} from './helpers/setup.js';

const app = await loadApp();
const BASE = '/api/v1/user';
const USER = { userId: 42, role: 'PATIENT' };

const protectedRoutes = [
  { method: 'get', path: `${BASE}/profile` },
  { method: 'post', path: `${BASE}/profile` },
  { method: 'patch', path: `${BASE}/profile` },
  { method: 'post', path: `${BASE}/deletion-request` },
  { method: 'post', path: `${BASE}/appointments` },
];

for (const { method, path } of protectedRoutes) {
  describe(`${method.toUpperCase()} ${path} - access control`, () => {
    it('returns 401 when no token is sent', async () => {
      const res = await request(app)[method](path);

      assert.equal(res.status, 401);
      assert.equal(res.body.reason, 'Access Token Missing');
    });

    it('returns 401 for an invalid token', async () => {
      const res = await request(app)[method](path).set('Authorization', wrongSecretBearer());

      assert.equal(res.status, 401);
      assert.equal(res.body.reason, 'Invalid Token');
    });
  });
}

describe('GET /api/v1/user/profile', () => {
  it('returns the aggregate user profile by the authenticated user ID', async () => {
    const user = { id: 42, user_id: 42, profile_exists: true, gender: 'MALE' };
    clients.user.getUserProfile = grpcReply(user);

    const res = await request(app).get(`${BASE}/profile`).set('Authorization', bearer(USER));

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'User profile retrieved successfully');
    assert.deepEqual(res.body.data, user);
    assert.deepEqual(requestOf(clients.user.getUserProfile), { user_id: 42 });
  });

  it('returns 404 when the account does not exist', async () => {
    clients.user.getUserProfile = grpcFail(grpcError(5, 'User not found'));

    const res = await request(app).get(`${BASE}/profile`).set('Authorization', bearer(USER));

    assert.equal(res.status, 404);
    assert.equal(res.body.reason, 'User not found');
  });
});

describe('POST /api/v1/user/appointments', () => {
  const body = {
    package_id: 3,
    appointment_date: '2027-01-20',
    start_time: '09:00',
    end_time: '09:30',
    reason: 'Routine consultation',
  };

  it('books an appointment for the authenticated patient', async () => {
    const appointment = { appointment_id: 18, status: 'PENDING' };
    clients.user.selectappointment = grpcReply(appointment);

    const res = await request(app)
      .post(`${BASE}/appointments`)
      .set('Authorization', bearer(USER))
      .send(body);

    assert.equal(res.status, 201);
    assert.equal(res.body.message, 'Appointment booked successfully');
    assert.deepEqual(res.body.data, appointment);
    assert.deepEqual(requestOf(clients.user.selectappointment), {
      patient_id: USER.userId,
      ...body,
    });
  });

  it('rejects invalid appointment time ranges before calling the user service', async () => {
    clients.user.selectappointment = grpcReply({});

    const res = await request(app)
      .post(`${BASE}/appointments`)
      .set('Authorization', bearer(USER))
      .send({ ...body, end_time: '08:30' });

    assert.equal(res.status, 400);
    assert.equal(clients.user.selectappointment.mock.callCount(), 0);
  });

  it('requires a PATIENT role', async () => {
    const res = await request(app)
      .post(`${BASE}/appointments`)
      .set('Authorization', bearer({ userId: 9, role: 'DOCTOR' }))
      .send(body);

    assert.equal(res.status, 403);
  });
});

describe('POST /api/v1/user/profile', () => {
  it('creates a profile for the authenticated account, ignoring a body user ID', async () => {
    const user = { id: 42, user_id: 42, profile_exists: true, gender: 'MALE' };
    clients.user.createUserProfile = grpcReply(user);

    const res = await request(app)
      .post(`${BASE}/profile`)
      .set('Authorization', bearer(USER))
      .send({ user_id: 999, date_of_birth: '2000-01-01', gender: 'MALE', address: 'Kathmandu' });

    assert.equal(res.status, 201);
    assert.equal(res.body.message, 'User profile created successfully');
    assert.deepEqual(requestOf(clients.user.createUserProfile), {
      user_id: 42,
      date_of_birth: '2000-01-01',
      gender: 'MALE',
      address: 'Kathmandu',
    });
  });

  it('rejects invalid profile fields before calling the user service', async () => {
    clients.user.createUserProfile = grpcReply({});

    const res = await request(app)
      .post(`${BASE}/profile`)
      .set('Authorization', bearer(USER))
      .send({ gender: 'UNKNOWN' });

    assert.equal(res.status, 400);
    assert.equal(clients.user.createUserProfile.mock.callCount(), 0);
  });
});

describe('PATCH /api/v1/user/profile', () => {
  it('updates account and profile fields through the unified user operation', async () => {
    clients.user.updateUserProfile = grpcReply({ id: 42, address: 'Pokhara' });

    const res = await request(app)
      .patch(`${BASE}/profile`)
      .set('Authorization', bearer(USER))
      .send({ address: 'Pokhara' });

    assert.equal(res.status, 200);
    assert.equal(res.body.message, 'User profile updated successfully');
    assert.deepEqual(requestOf(clients.user.updateUserProfile), {
      user_id: 42,
      first_name: '',
      has_first_name: false,
      last_name: '',
      has_last_name: false,
      phone_number: '',
      has_phone_number: false,
      date_of_birth: '',
      has_date_of_birth: false,
      gender: '',
      has_gender: false,
      address: 'Pokhara',
      has_address: true,
    });
  });
});

describe('POST /api/v1/user/deletion-request', () => {
  it('submits a deletion request for the authenticated user', async () => {
    const reply = {
      request_id: 7,
      status: 'PENDING',
      message: 'Account deletion request submitted for admin review',
    };
    clients.user.requestAccountDeletion = grpcReply(reply);

    const res = await request(app)
      .post(`${BASE}/deletion-request`)
      .set('Authorization', bearer(USER));

    assert.equal(res.status, 202);
    assert.equal(res.body.message, reply.message);
    assert.deepEqual(res.body.data, reply);
    assert.deepEqual(requestOf(clients.user.requestAccountDeletion), { user_id: 42 });
  });

  it('returns 409 when a request is already pending', async () => {
    clients.user.requestAccountDeletion = grpcFail(
      grpcError(6, 'A deletion request is already pending'),
    );

    const res = await request(app)
      .post(`${BASE}/deletion-request`)
      .set('Authorization', bearer(USER));

    assert.equal(res.status, 409);
    assert.equal(res.body.reason, 'A deletion request is already pending');
  });
});

describe('Unknown routes', () => {
  it('returns 404 for a route that does not exist', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');

    assert.equal(res.status, 404);
  });
});
