import './config/env.js';
import sequelize from '../../../shared/config/database.js';
import app from './app.js';
import { startGrpcServer } from './grpc/server.js';
import http from 'node:http';
import './models/index.js';
import redisClient from './config/redis.js';
import logger from '../../../shared/utils/logger.js';

const PORT = process.env.DOCTOR_SERVICE_PORT;

const startServer = async () => {
  try {
    await sequelize.authenticate();
    try {
      await redisClient.connect();
      logger.info('Redis connection Sucess: Doctor Service');
    } catch (error) {
      logger.error('Redis connection Error: Doctor Service', error);
    }

    startGrpcServer();

    const server = http.createServer(app);
    server.listen(PORT, () => {
      logger.info(`Doctor Server listening on PORT: ${PORT}`);
    });
  } catch (error) {
    logger.error(`Failed to start Doctor Server, Error: ${error}`);
    process.exit(1);
  }
};

startServer();
