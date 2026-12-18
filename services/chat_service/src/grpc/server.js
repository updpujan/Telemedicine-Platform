import grpc from '@grpc/grpc-js';
import logger from '../../../../shared/utils/logger.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProto } from '../../../../shared/grpc/proto-loader.js';
import logger from '../../../../shared/utils/logger.js';
import {
  endChatRoomHandler,
  getChatHistoryHandler,
  getChatRoomsHandler,
  startChatRoomHandler,
} from './handlers/chatHandlers.js';
import { sendNotificationHandler } from './handlers/notificationHandlers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const chatProtoPath = path.join(__dirname, '../../../../shared/proto/chat.proto');
const chatProto = loadProto(chatProtoPath).Chat;

const grpcServer = new grpc.Server();

grpcServer.addService(chatProto.ChatService.service, {
  getChatRooms: getChatRoomsHandler,
  getChatHistory: getChatHistoryHandler,
  startChatRoom: startChatRoomHandler,
  endChatRoom: endChatRoomHandler,
});

grpcServer.addService(chatProto.SendNotificationService.service, {
  sendNotification: sendNotificationHandler,
});

const CHAT_GRPC_URL = process.env.GRPC_CHAT_SERVICE_URL;

const startGrpcServer = () =>
  new Promise((resolve, reject) => {
    grpcServer.bindAsync(CHAT_GRPC_URL, grpc.ServerCredentials.createInsecure(), (error, port) => {
      if (error) {
        logger.error('Failed to start Chat gRPC server:', error);
        reject(error);
        process.exit(1);
      }

      logger.info(`Chat gRPC server running on port ${port}`);
      resolve(port);
    });
  });

export default startGrpcServer;
