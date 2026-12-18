import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

const swaggerFiles = {
  admin: 'admin.yaml',
  appointment: 'appointment.yaml',
  availability: 'availability.yaml',
  auth: 'auth.yaml',
  chat: 'chat.yaml',
  doctor: 'doctor.yaml',
  'doctor-packages': 'doctor-packages.yaml',
  payment: 'payment.yaml',
  notification: 'notification.yaml',
  user: 'user.yaml',
  specializations: 'specializations.yaml',
};

const docsDirectory = path.join(process.cwd(), 'src/docs');
const swaggerSpecs = Object.fromEntries(
  Object.entries(swaggerFiles).map(([name, fileName]) => [
    name,
    parse(fs.readFileSync(path.join(docsDirectory, fileName), 'utf8')),
  ]),
);

export default swaggerSpecs;
