import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

const service = {
  initializePayment: mock.fn(async () => ({ id: 1, status: 'INITIATED' })),
  verifyPayment: mock.fn(async () => ({ id: 1, status: 'COMPLETED' })),
  getPaymentHistory: mock.fn(async () => ({
    payments: [{ id: 1, status: 'COMPLETED' }],
    pagination: { total: 1, limit: 20, offset: 0 },
  })),
};
const grpcErrorHandler = mock.fn((error, callback) => callback(error));

mock.module(new URL('../services/payment.service.js', import.meta.url).href, {
  exports: service,
});
mock.module(new URL('../../../../shared/utils/grpcErrorHandler.js', import.meta.url).href, {
  exports: { grpcErrorHandler },
});

const handlers = await import('../grpc/handlers/payment.handler.js');

describe('payment gRPC handlers', () => {
  it('initializes a payment and returns the standard response envelope', async () => {
    const callback = mock.fn();
    const request = { appointment_id: 8, user_id: 12 };

    await handlers.initializePaymentHandler({ request }, callback);

    assert.deepEqual(callback.mock.calls[0].arguments, [
      null,
      {
        status: 200,
        message: 'Payment initialized',
        data: { id: 1, status: 'INITIATED' },
      },
    ]);
    assert.deepEqual(service.initializePayment.mock.calls.at(-1).arguments, [request]);
  });

  it('passes pidx to payment verification', async () => {
    const callback = mock.fn();

    await handlers.verifyPaymentHandler({ request: { pidx: 'PIDX-9' } }, callback);

    assert.deepEqual(service.verifyPayment.mock.calls.at(-1).arguments, ['PIDX-9']);
    assert.equal(callback.mock.calls[0].arguments[1].message, 'Payment status verified');
  });

  it('returns list pagination in the history response', async () => {
    const callback = mock.fn();
    const request = { user_id: 12, role: 'PATIENT', limit: 20, offset: 0 };

    await handlers.getPaymentHistoryHandler({ request }, callback);

    assert.deepEqual(callback.mock.calls[0].arguments[1], {
      status: 200,
      message: 'Payment history retrieved',
      data: [{ id: 1, status: 'COMPLETED' }],
      pagination: { total: 1, limit: 20, offset: 0 },
    });
    assert.deepEqual(service.getPaymentHistory.mock.calls.at(-1).arguments, [request]);
  });

  it('converts service failures through the shared gRPC error handler', async () => {
    const failure = new Error('payment not found');
    service.verifyPayment.mock.mockImplementationOnce(async () => {
      throw failure;
    });
    const callback = mock.fn();

    await handlers.verifyPaymentHandler({ request: { pidx: 'missing' } }, callback);

    assert.equal(grpcErrorHandler.mock.calls.at(-1).arguments[0], failure);
    assert.equal(grpcErrorHandler.mock.calls.at(-1).arguments[1], callback);
  });
});
