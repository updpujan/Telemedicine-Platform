import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

let updatedUser;
let revokeError;

const UserRepository = {
  update: mock.fn(async () => updatedUser),
};
const revokeUserRefreshTokens = mock.fn(async () => {
  if (revokeError) {
    throw revokeError;
  }
});
const notificationClient = {
  createNotification: mock.fn((_request, callback) => callback(null, { status: 200 })),
};

const serviceUrl = new URL('../services/User.service.js', import.meta.url);
mock.module(new URL('../../../../shared/config/database.js', serviceUrl).href, {
  exports: { default: {} },
});
mock.module(new URL('../models/index.js', serviceUrl).href, {
  exports: { User: {}, UserProfile: {}, UserDeletionRequest: {} },
});
mock.module(new URL('../repository/User.repo.js', serviceUrl).href, {
  exports: { default: UserRepository },
});
mock.module(new URL('../grpc/clients/auth.client.js', serviceUrl).href, {
  exports: { revokeUserRefreshTokens },
});
mock.module(new URL('../grpc/clients/notification.client.js', serviceUrl).href, {
  exports: { default: notificationClient },
});

const { updateUserStatus } = await import(serviceUrl.href);

beforeEach(() => {
  updatedUser = {
    toJSON: () => ({
      id: 21,
      account_status: 'SUSPENDED',
    }),
  };
  revokeError = null;
  UserRepository.update.mock.resetCalls();
  revokeUserRefreshTokens.mock.resetCalls();
});

describe('updateUserStatus', () => {
  it('revokes stored refresh tokens when suspending a user', async () => {
    const result = await updateUserStatus(21, 'SUSPENDED');

    assert.equal(result.account_status, 'SUSPENDED');
    assert.deepEqual(UserRepository.update.mock.calls[0].arguments, [
      21,
      { account_status: 'SUSPENDED' },
    ]);
    assert.deepEqual(revokeUserRefreshTokens.mock.calls[0].arguments, [21]);
  });

  it('does not revoke refresh tokens when setting another status', async () => {
    await updateUserStatus(21, 'ACTIVE');

    assert.equal(revokeUserRefreshTokens.mock.callCount(), 0);
  });

  it('surfaces Auth-service failures instead of reporting suspension as complete', async () => {
    revokeError = new Error('Auth service unavailable');

    await assert.rejects(updateUserStatus(21, 'SUSPENDED'), revokeError);
    assert.equal(UserRepository.update.mock.callCount(), 1);
  });
});
