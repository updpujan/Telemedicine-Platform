import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

import { bearer, clients, grpcFail, grpcReply, loadApp } from './helpers/setup.js';

const app = await loadApp();

describe('notification REST routes', () => {
  it('requires authentication to fetch a notification', async () => {
    const response = await request(app).get('/api/v1/notifications/abc');

    assert.equal(response.status, 401);
    assert.equal(clients.notification.getNotificationbyId?.mock.callCount() ?? 0, 0);
  });

  it('returns the notification fetched for the authenticated user', async () => {
    clients.notification.getNotificationbyId = grpcReply({
      id: 'abc',
      user_id: 12,
      message: 'Appointment reminder',
    });

    const response = await request(app)
      .get('/api/v1/notifications/abc')
      .set('Authorization', bearer({ userId: 12, role: 'PATIENT' }));

    assert.equal(response.status, 200);
    assert.equal(response.body.sucess, true);
    assert.equal(response.body.message, 'Notification fetched successfully');
    assert.deepEqual(response.body.data, {
      id: 'abc',
      user_id: 12,
      message: 'Appointment reminder',
    });
  });

  it('returns the user notification list and pagination', async () => {
    clients.notification.getUserNotification = grpcReply({
      data: [{ id: 'abc', is_read: false }],
      pagination: { limit: 5, offset: 0, total: 1 },
    });

    const response = await request(app)
      .get('/api/v1/notifications/user/ID?limit=5&offset=0')
      .set('Authorization', bearer({ userId: 12, role: 'PATIENT' }));

    assert.equal(response.status, 200);
    assert.deepEqual(response.body.data, [{ id: 'abc', is_read: false }]);
    assert.deepEqual(response.body.pagination, { limit: 5, offset: 0, total: 1 });
  });

  it('marks a notification read without returning a data field', async () => {
    clients.notification.marknotification = grpcReply({ message: 'Notification marked as read' });

    const response = await request(app)
      .patch('/api/v1/notifications/abc/read')
      .set('Authorization', bearer({ userId: 12, role: 'PATIENT' }));

    assert.equal(response.status, 200);
    assert.equal(response.body.message, 'Notification marked as read');
    assert.equal('data' in response.body, false);
  });

  it('forwards notification service failures through the gateway error handler', async () => {
    clients.notification.getNotificationbyId = grpcFail(
      Object.assign(new Error('Notification not found'), {
        code: 5,
        details: 'Notification not found',
      }),
    );

    const response = await request(app)
      .get('/api/v1/notifications/missing')
      .set('Authorization', bearer({ userId: 12, role: 'PATIENT' }));

    assert.equal(response.status, 404);
    assert.equal(response.body.message, 'NOT_FOUND');
  });
});
