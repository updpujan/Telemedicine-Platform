import grpc from '@grpc/grpc-js';
import logger from '../../../../shared/utils/logger.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadProto } from '../../../../shared/grpc/proto-loader.js';
import {
  getPaymentHistoryHandler,
  initializePaymentHandler,
  verifyPaymentHandler,
} from './handlers/payment.handler.js';
import logger from '../../../../shared/utils/logger.js';

const currentFile = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFile);
const protoPath = path.resolve(currentDir, '../../../../shared/proto/payment.proto');
const paymentProto = loadProto(protoPath).Payment;
const grpcServer = new grpc.Server();

grpcServer.addService(paymentProto.PaymentService.service, {
  initializePayment: initializePaymentHandler,
  verifyPayment: verifyPaymentHandler,
  getPaymentHistory: getPaymentHistoryHandler,
});

export const startPaymentGrpcServer = () => {
  const address = process.env.GRPC_PAYMENT_SERVICE_URL;
  if (!address) {
    throw new Error('GRPC_PAYMENT_SERVICE_URL is not configured');
  }

  grpcServer.bindAsync(address, grpc.ServerCredentials.createInsecure(), (error, port) => {
    if (error) {
      logger.error('Failed to start Payment gRPC server', { error: error.message });
      process.exit(1);
    }
    logger.info(`Payment gRPC server running on port ${port}`);
  });
};
