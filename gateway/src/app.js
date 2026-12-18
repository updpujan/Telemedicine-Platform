import express from 'express';
import swaggerUi from 'swagger-ui-express';
import morgan from 'morgan';
import doctorRoute from './routes/doctor.Routes.js';
import AuthRoutes from './routes/auth.route.js';
import AdminRoutes from './routes/admin.route.js';
import UserRoutes from './routes/user.route.js';
import AppointmentRoutes from './routes/appointment.route.js';
import SpecializationRoutes from './routes/specialization.routes.js';
import DoctorPackageRoutes from './routes/doctor-package.routes.js';
import avalibilityRoutes from './routes/availability.routes.js';
import PaymentROutes from './routes/payment.routes.js';
import notificationRoutes from './routes/notification.route.js';
import chatRoutes from './routes/chat.routes.js';

import logger from './utils/logger.js';
import { errorHandler } from './middlewares/errorHandler.js';
import swaggerSpecs from './config/swagger.js';
import cookieParser from 'cookie-parser';

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(
  morgan('combined', {
    stream: {
      write: (message) => logger.info(message.trim()),
    },
  }),
);

app.get('/api-docs/openapi/:name.json', (req, res) => {
  const swaggerSpec = swaggerSpecs[req.params.name];
  if (!swaggerSpec) {
    return res.sendStatus(404);
  }
  return res.json(swaggerSpec);
});

app.use(
  '/api-docs',
  swaggerUi.serve,
  swaggerUi.setup(undefined, {
    explorer: true,
    swaggerUrls: Object.entries(swaggerSpecs).map(([name, spec]) => ({
      name: spec.tags[0].name,
      url: `/api-docs/openapi/${name}.json`,
    })),
  }),
);

app.use('/api/v1/doctor', doctorRoute);
app.use('/api/v1/auth', AuthRoutes);
app.use('/api/v1/admin', AdminRoutes);
app.use('/api/v1/specializations', SpecializationRoutes);
app.use('/api/v1/user', UserRoutes);
app.use('/api/v1/appointment', AppointmentRoutes);
app.use('/api/v1/doctor-packages', DoctorPackageRoutes);
app.use('/api/v1/availability', avalibilityRoutes);
app.use('/api/v1/payments', PaymentROutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/chats', chatRoutes);

//centralized error handler
app.use(errorHandler);

export default app;
