import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const sequelize = {
  query: mock.fn(async () => []),
  transaction: mock.fn(),
};
const paymentModel = {
  findOne: mock.fn(async () => null),
  findAndCountAll: mock.fn(async () => ({ count: 0, rows: [] })),
  findAll: mock.fn(async () => []),
};

mock.module(new URL('../../../../shared/config/database.js', import.meta.url).href, {
  exports: { default: sequelize },
});
mock.module(new URL('../models/Payment.js', import.meta.url).href, {
  exports: { default: paymentModel },
});

const { getPaymentHistory, expireStalePayments } = await import('../services/payment.service.js');

beforeEach(() => {
  for (const fn of [
    sequelize.query,
    sequelize.transaction,
    paymentModel.findOne,
    paymentModel.findAndCountAll,
    paymentModel.findAll,
  ]) {
    fn.mock.resetCalls();
  }
  sequelize.query.mock.mockImplementation(async () => []);
  paymentModel.findAndCountAll.mock.mockImplementation(async () => ({ count: 0, rows: [] }));
  paymentModel.findAll.mock.mockImplementation(async () => []);
});

describe('payment service history and expiration', () => {
  it('rejects roles that are not allowed to view payment history', async () => {
    await assert.rejects(getPaymentHistory({ user_id: 8, role: 'GUEST' }), {
      message: 'This role cannot view payment history',
    });

    assert.equal(paymentModel.findAndCountAll.mock.callCount(), 0);
  });

  it('requires a patient profile before querying payments', async () => {
    sequelize.query.mock.mockImplementationOnce(async () => []);

    await assert.rejects(getPaymentHistory({ user_id: 8, role: 'PATIENT' }), {
      message: 'Patient profile not found',
    });

    assert.equal(paymentModel.findAndCountAll.mock.callCount(), 0);
  });

  it('returns empty history with pagination for an administrator', async () => {
    const result = await getPaymentHistory({
      user_id: 8,
      role: 'ADMIN',
      status: 'ALL',
      limit: 20,
      offset: 5,
    });

    assert.deepEqual(result.payments, []);
    assert.deepEqual(result.pagination, {
      total: 0,
      limit: 20,
      offset: 5,
      hasNextPage: false,
      hasPreviousPage: true,
    });
    assert.deepEqual(paymentModel.findAndCountAll.mock.calls[0].arguments[0], {
      where: {},
      order: [['created_at', 'DESC']],
      limit: 20,
      offset: 5,
    });
  });

  it('does not issue expiration updates when there are no stale payments', async () => {
    await expireStalePayments();

    assert.equal(paymentModel.findAll.mock.callCount(), 1);
    assert.equal(sequelize.transaction.mock.callCount(), 0);
    assert.equal(sequelize.query.mock.callCount(), 0);
  });
});
