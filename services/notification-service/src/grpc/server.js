import grpc from '@grpc/grpc-js';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadProto } from '../../../../shared/grpc/proto-loader.js';
import logger from '../../../../shared/utils/logger.js';

import {
  createNotificationHandler,
  getNotificationByIdHandler,
  getNotificationsByUserIdHandler,
  markNotificationAsReadHandler,
} from './handlers/notification.handler.js';
import logger from '../../../../shared/utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const protoPath = path.join(__dirname, '../../../../shared/proto/notification.proto');
const notificationProto = loadProto(protoPath).Notification;
const notificationService = notificationProto.NotificationService;

const grpcServer = new grpc.Server();

grpcServer.addService(notificationService.service, {
  createNotification: createNotificationHandler,
  getNotificationbyId: getNotificationByIdHandler,
  getUserNotification: getNotificationsByUserIdHandler,
  marknotification: markNotificationAsReadHandler,
});

const NOTIFICATION_GRPC_URL = process.env.GRPC_NOTIFICATION_SERVICE_URL;

export const startGrpcServer = () => {
  grpcServer.bindAsync(
    `${NOTIFICATION_GRPC_URL}`,
    grpc.ServerCredentials.createInsecure(),
    (error, _port) => {
      if (error) {
        logger.error('Failed to start Notification gRPC server', { error: error.message });
        process.exit(1);
      }
      logger.info(`Notification gRPC server started on ${NOTIFICATION_GRPC_URL}`);
    },
  );
};
