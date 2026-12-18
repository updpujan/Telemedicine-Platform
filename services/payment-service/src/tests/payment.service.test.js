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
  findByPk: mock.fn(async () => null),
};
const transaction = { LOCK: { UPDATE: 'UPDATE' } };
sequelize.transaction.mock.mockImplementation(async (callback) => callback(transaction));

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
    paymentModel.findByPk,
  ]) {
    fn.mock.resetCalls();
  }
  sequelize.query.mock.mockImplementation(async () => []);
  paymentModel.findAndCountAll.mock.mockImplementation(async () => ({ count: 0, rows: [] }));
  paymentModel.findAll.mock.mockImplementation(async () => []);
  paymentModel.findByPk.mock.mockImplementation(async () => null);
  sequelize.transaction.mock.mockImplementation(async (callback) => callback(transaction));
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

  it('queries only eligible expired active payments in bounded batches', async () => {
    await expireStalePayments();
    const query = paymentModel.findAll.mock.calls[0].arguments[0];
    assert.equal(query.limit, 100);
    assert.deepEqual(query.order, [
      ['expires_at', 'ASC'],
      ['id', 'ASC'],
    ]);
    assert.deepEqual(query.where.status[Object.getOwnPropertySymbols(query.where.status)[0]], [
      'INITIATED',
      'PENDING',
    ]);
    assert.ok(query.where.expires_at);
  });

  it('propagates database failures from the expiration scan', async () => {
    const failure = new Error('database failed');
    paymentModel.findAll.mock.mockImplementationOnce(async () => {
      throw failure;
    });
    await assert.rejects(expireStalePayments(), (error) => error === failure);
  });

  it('does not run overlapping expiration scans', async () => {
    let releaseScan;
    paymentModel.findAll.mock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseScan = resolve;
        }),
    );
    const activeScan = expireStalePayments();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(await expireStalePayments(), 0);
    releaseScan([]);
    await activeScan;
    assert.equal(paymentModel.findAll.mock.callCount(), 1);
  });

  it('expires an eligible payment and cancels only its pending appointment', async () => {
    const payment = {
      id: 9,
      appointment_id: 19,
      status: 'PENDING',
      expires_at: new Date(0),
      update: mock.fn(async function (values) {
        this.status = values.status;
      }),
    };
    const batches = [[{ id: 9 }], []];
    paymentModel.findAll.mock.mockImplementation(async () => batches.shift() || []);
    paymentModel.findByPk.mock.mockImplementationOnce(async () => payment);
    const count = await expireStalePayments();
    assert.equal(count, 1);
    assert.equal(payment.status, 'EXPIRED');
    assert.equal(payment.update.mock.calls[0].arguments[0].status, 'EXPIRED');
    assert.match(sequelize.query.mock.calls[0].arguments[0], /status = 'PENDING'/);
  });
});
