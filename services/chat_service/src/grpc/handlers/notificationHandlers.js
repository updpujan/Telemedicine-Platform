import { grpcErrorHandler } from '../../../../../shared/utils/grpcErrorHandler.js';
import { sendNotificationToUser } from '../../sockets/notificationEmitter.js';

export const sendNotificationHandler = async (call, callback) => {
  try {
    const { user_id, title, type } = call.request;

    await sendNotificationToUser(user_id, { type, title });
    return callback(null, {});
  } catch (error) {
    return grpcErrorHandler(error, callback);
  }
};
