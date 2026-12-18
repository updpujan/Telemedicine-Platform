import grpc from '@grpc/grpc-js';
import logger from '../../../../shared/utils/logger.js';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadProto } from '../../../../shared/grpc/proto-loader.js';
import logger from '../../../../shared/utils/logger.js';

import {
  registerUserHandler,
  loginUserHandler,
  refreshAccessTokenHandler,
  logoutUserHandler,
  revokeUserRefreshTokensHandler,
} from './handlers/auth.handler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const protoPath = path.join(__dirname, '../../../../shared/proto/auth.proto');
const authProto = loadProto(protoPath).Auth;

// Create gRPC server
const grpcServer = new grpc.Server();

// Register AuthService methods
grpcServer.addService(authProto.AuthService.service, {
  registerUser: registerUserHandler,
  loginUser: loginUserHandler,
  refreshAccessToken: refreshAccessTokenHandler,
  logoutUser: logoutUserHandler,
  revokeUserRefreshTokens: revokeUserRefreshTokensHandler,
});

// Start gRPC server
const AUTH_GRPC_URL = process.env.GRPC_AUTH_SERVICE_URL;

export const startGrpcServer = () => {
  grpcServer.bindAsync(
    `${AUTH_GRPC_URL}`,
    grpc.ServerCredentials.createInsecure(),
    (error, port) => {
      if (error) {
        logger.error('Failed to start Auth gRPC server:', error);
        process.exit(1);
      }

      logger.info(`Auth gRPC server running on port ${port}`);
    },
  );
};
