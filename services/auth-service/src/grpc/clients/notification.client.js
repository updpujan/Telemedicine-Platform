import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROTO_PATH = path.resolve(__dirname, '../../../../../shared/proto/notification.proto');

const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true, //options for oneof fields
});

const notificationProto = grpc.loadPackageDefinition(packageDefinition); //package definition into objects that gRPC can use.

const notificationClient = new notificationProto.Notification.NotificationService(
  process.env.GRPC_NOTIFICATION_SERVICE_URL || 'localhost:50055',
  grpc.credentials.createInsecure(),
);

export default notificationClient;
