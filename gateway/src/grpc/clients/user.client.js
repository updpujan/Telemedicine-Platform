import grpc from '@grpc/grpc-js';
import userProto from '../proto/user.proto.js';

const userClient = new userProto.UserService(
  process.env.GRPC_USER_SERVICE_URL,
  grpc.credentials.createInsecure(),
);

export default userClient;
