import path from 'node:path';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import logger from '../../../../shared/utils/logger.js';
import { loadProto } from '../../../../shared/grpc/proto-loader.js';
import {
  getAllUsersHandler,
  getUserProfileHandler,
  createUserProfileHandler,
  updateUserProfileHandler,
  updateUserStatusHandler,
  getUserInfoBatchHandler,
  requestAccountDeletionHandler,
  getAccountDeletionRequestsHandler,
  reviewAccountDeletionHandler,
  selectappointmentHandler,
  getUsersByRoleHandler,
  createPackageReviewHandler,
  updatePackageReviewHandler,
  deletePackageReviewHandler,
} from './handlers/user.handler.js';
import { getPatientAppointmentsHandler } from './handlers/appointment.handler.js';
import logger from '../../../../shared/utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load User proto
const USER_PROTO_PATH = path.resolve(__dirname, '../../../../shared/proto/user.proto');
const userProto = loadProto(USER_PROTO_PATH).User;

// Create ONE gRPC server
const grpcServer = new grpc.Server();

grpcServer.addService(userProto.UserService.service, {
  getAllUsers: getAllUsersHandler,
  getUserProfile: getUserProfileHandler,
  createUserProfile: createUserProfileHandler,
  updateUserProfile: updateUserProfileHandler,
  updateUserStatus: updateUserStatusHandler,
  getUserInfoBatch: getUserInfoBatchHandler,
  requestAccountDeletion: requestAccountDeletionHandler,
  getAccountDeletionRequests: getAccountDeletionRequestsHandler,
  reviewAccountDeletion: reviewAccountDeletionHandler,
  getUsersByRole: getUsersByRoleHandler,
  selectappointment: selectappointmentHandler,
  createPackageReview: createPackageReviewHandler,
  updatePackageReview: updatePackageReviewHandler,
  deletePackageReview: deletePackageReviewHandler,
  getPatientAppointments: getPatientAppointmentsHandler,
});

// Start gRPC server
const USER_GRPC_URL = process.env.GRPC_USER_SERVICE_URL;

export const startUserGrpcServer = () => {
  grpcServer.bindAsync(USER_GRPC_URL, grpc.ServerCredentials.createInsecure(), (error, port) => {
    if (error) {
      logger.error('Failed to start User gRPC server', { error: error.message });
      process.exit(1);
    }

    logger.info(`User gRPC server running on port ${port}`);
  });
};
