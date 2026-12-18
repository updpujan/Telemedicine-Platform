import './config/env.js';
import sequelize from '../../../shared/config/database.js';
import { startGrpcServer } from './grpc/server.js';
import { connectRabbitMQ } from './config/rabbitmq.js';
import logger from '../../../shared/utils/logger.js';
import app from './app.js';

import http from 'node:http';

const PORT = process.env.AUTH_SERVICE_PORT;

const startServer = async () => {
  try {
    await sequelize.authenticate();
    logger.info('Database Connection sucess');

    await connectRabbitMQ();

    startGrpcServer();

    const server = http.createServer(app);
    server.listen(PORT, () => {
      logger.info(`GateWay Server Listing on PORT:${PORT}`);
    });
  } catch (err) {
    logger.error('Failed to start server', err);
    process.exit(1);
  }
};
startServer();
