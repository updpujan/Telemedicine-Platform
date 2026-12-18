import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const transaction = { LOCK: { UPDATE: 'UPDATE' } };
const sequelize = {
  transaction: mock.fn(async (callback) => callback(transaction)),
  query: mock.fn(async () => [[]]),
};

const deletionRequest = {
  id: 8,
  user_id: 55,
  status: 'PENDING',
  update: mock.fn(async function (values) {
    Object.assign(this, values);
  }),
};

const User = {
  destroy: mock.fn(async () => 1),
};
const UserDeletionRequest = {
  findByPk: mock.fn(async () => deletionRequest),
};
const revokeUserRefreshTokens = mock.fn(async () => undefined);

const serviceUrl = new URL('../services/User.service.js', import.meta.url);
mock.module(new URL('../../../../shared/config/database.js', serviceUrl).href, {
  exports: { default: sequelize },
});
mock.module(new URL('../models/index.js', serviceUrl).href, {
  exports: { User, UserProfile: {}, UserDeletionRequest },
});
mock.module(new URL('../repository/User.repo.js', serviceUrl).href, {
  exports: { default: {} },
});
mock.module(new URL('../grpc/clients/auth.client.js', serviceUrl).href, {
  exports: { revokeUserRefreshTokens },
});

const { reviewAccountDeletion } = await import(serviceUrl.href);

beforeEach(() => {
  deletionRequest.status = 'PENDING';
  deletionRequest.update.mock.resetCalls();
  User.destroy.mock.resetCalls();
  UserDeletionRequest.findByPk.mock.resetCalls();
  sequelize.query.mock.resetCalls();
  sequelize.transaction.mock.resetCalls();
  revokeUserRefreshTokens.mock.resetCalls();
});

describe('reviewAccountDeletion', () => {
  it('records a rejection without deleting account data', async () => {
    const response = await reviewAccountDeletion({
      request_id: 8,
      admin_id: 3,
      decision: 'REJECTED',
      rejection_reason: 'Pending consultation exists',
    });

    assert.deepEqual(response, {
      status: 'REJECTED',
      message: 'Account deletion request rejected',
    });
    assert.equal(deletionRequest.status, 'REJECTED');
    assert.equal(deletionRequest.reviewed_by, 3);
    assert.equal(deletionRequest.rejection_reason, 'Pending consultation exists');
    assert.equal(sequelize.query.mock.callCount(), 0);
    assert.equal(User.destroy.mock.callCount(), 0);
  });

  it('records approval without deleting the account in this service operation', async () => {
    const response = await reviewAccountDeletion({
      request_id: 8,
      admin_id: 3,
      decision: 'APPROVED',
    });

    assert.deepEqual(response, {
      status: 'APPROVED',
      message: 'Account deletion request approved',
    });
    assert.equal(deletionRequest.status, 'APPROVED');
    assert.equal(deletionRequest.reviewed_by, 3);
    assert.equal(sequelize.query.mock.callCount(), 0);
    assert.equal(User.destroy.mock.callCount(), 0);
    assert.equal(sequelize.transaction.mock.callCount(), 0);
  });

  it('rejects invalid decisions without deleting data', async () => {
    await assert.rejects(
      reviewAccountDeletion({ request_id: 8, admin_id: 3, decision: 'UNKNOWN' }),
      { message: 'Decision must be APPROVED or REJECTED' },
    );

    assert.equal(UserDeletionRequest.findByPk.mock.callCount(), 0);
    assert.equal(sequelize.query.mock.callCount(), 0);
    assert.equal(User.destroy.mock.callCount(), 0);
  });
});
