import './config/env.js';
import sequelize from '../../../shared/config/database.js';
import { expireStalePayments } from './services/payment.service.js';
import { startPaymentGrpcServer } from './grpc/server.js';
import logger from '../../../shared/utils/logger.js';

const startServer = async () => {
  try {
    await sequelize.authenticate();
    logger.info('Payment Service database connected');
    startPaymentGrpcServer();

    await expireStalePayments();
    const expiryTimer = setInterval(() => {
      expireStalePayments().catch((error) => {
        logger.error('Failed to expire payment holds:', error);
      });
    }, 60_000);

    expiryTimer.unref();
  } catch (error) {
    logger.error('Failed to start Payment Service:', error);
    process.exit(1);
  }
};

startServer();
