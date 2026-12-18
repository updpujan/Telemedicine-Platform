// Register gRPC client mocks before loading app.js; module mocks affect later imports.
import { mock } from 'node:test';
import jwt from 'jsonwebtoken';

export const JWT_SECRET = 'test-jwt-secret';
process.env.JWT_SECRET = JWT_SECRET;

export const clients = {
  auth: {},
  user: {},
  doctor: {},
  appointment: {},
  availability: {},
  specialization: {},
  doctorPackage: {},
  packageReview: {},
  payment: {},
  notification: {},
  chat: {},
};

const clientModules = {
  auth: 'auth',
  user: 'user',
  doctor: 'doctor',
  appointment: 'appointment',
  availability: 'doctorAvailibility',
  specialization: 'specialization',
  doctorPackage: 'doctorPackage',
  packageReview: 'packageReview',
  payment: 'payment',
  notification: 'notification',
  chat: 'chat',
};

for (const [name, moduleName] of Object.entries(clientModules)) {
  const specifier = new URL(`../../grpc/clients/${moduleName}.client.js`, import.meta.url).href;
  mock.module(specifier, { defaultExport: clients[name] });
}

export const loadApp = async () => (await import('../../app.js')).default;

/** Fake gRPC method that succeeds with `response`. */
export const grpcReply = (response) => mock.fn((_request, callback) => callback(null, response));

/** Fake gRPC method that fails with `error`. */
export const grpcFail = (error) => mock.fn((_request, callback) => callback(error));

/** Builds an error shaped like a @grpc/grpc-js ServiceError. */
export const grpcError = (code, details) =>
  Object.assign(new Error(`${code}: ${details}`), { code, details });

/** First argument (the gRPC request message) of the first call to a fake method. */
export const requestOf = (fakeMethod) => fakeMethod.mock.calls[0].arguments[0];

export const signToken = (payload = {}) =>
  jwt.sign({ userId: 1, role: 'PATIENT', ...payload }, JWT_SECRET, { expiresIn: '1h' });

export const bearer = (payload) => `Bearer ${signToken(payload)}`;

export const expiredBearer = (payload = {}) =>
  `Bearer ${jwt.sign(
    { userId: 1, role: 'PATIENT', ...payload, exp: Math.floor(Date.now() / 1000) - 60 },
    JWT_SECRET,
  )}`;

export const wrongSecretBearer = (payload = {}) =>
  `Bearer ${jwt.sign({ userId: 1, role: 'PATIENT', ...payload }, 'not-the-real-secret')}`;
