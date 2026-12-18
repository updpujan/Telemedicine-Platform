# Telemedicine Platform

Telemedicine Platform is a Node.js microservices backend for patient and doctor accounts, appointment booking, payments, notifications, and real-time chat. The Gateway exposes the versioned REST API; internal service communication uses gRPC.

## Architecture

```text
Web or mobile client ── REST ──> Gateway ── gRPC ──> Auth, User, Doctor,
                                   │                  Payment, Notification,
                                   │                  and Chat services
                                   └── Swagger UI      │
                                                       ├── MySQL via Sequelize
                                                       ├── RabbitMQ events
                                                       ├── Redis availability cache
                                                       └── Socket.IO chat
```

The Gateway applies authentication, role checks, and Zod validation before forwarding work to service handlers. Shared protobuf contracts are in `shared/proto/`. RabbitMQ carries registration and appointment reminder events. The notification service stores notifications, sends welcome email, and delivers appointment reminders. Chat supports real-time messaging through Socket.IO.

## Services

| Workspace | Responsibility |
|---|---|
| `gateway` | REST API, JWT middleware, validation, Swagger UI |
| `services/auth-service` | Registration, login, tokens, authentication RPCs |
| `services/user-service` | User profiles, appointments, account deletion |
| `services/doctor-service` | Doctor applications, profiles, packages, availability, reviews, specializations |
| `services/payment-service` | Khalti payment processing and payment history |
| `services/notification-service` | Persistent notifications, email, appointment reminders |
| `services/chat_service` | Chat rooms, messages, Socket.IO transport |

## Repository layout

```text
gateway/                 REST routes, controllers, schemas, Swagger, tests
services/<service>/      Independent service app, gRPC handlers and tests
shared/                  Protobuf contracts, database helpers, logger, utilities
migrations/              Sequelize migrations, seeders, database config
```

## Requirements and configuration

Use a Node.js version compatible with the dependencies and npm workspaces, plus MySQL and the infrastructure required by the enabled services (RabbitMQ and Redis). Configuration is loaded from dotenv files; copy the relevant `.env.example` files to `.env` and supply environment-specific credentials. Do not commit populated `.env` files.

The checked-in examples define these variable names (the examples do not specify usable deployment values):

| Purpose | Variables shown in examples |
|---|---|
| Database | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_DIALECT` |
| Tokens | `JWT_SECRET`, `JWT_EXPIRES_IN`, `REFRESH_TOKEN_SECRET`, `REFRESH_TOKEN_EXPIRES_IN` |
| Service ports | `GATEWAY_PORT`, `AUTH_SERVICE_PORT`, `CHAT_SERVICE_PORT`, `DOCTOR_SERVICE_PORT`, `NOTIFICATION_SERVICE_PORT`, `PAYMENT_SERVICE_PORT`, `USER_SERVICE_PORT` |
| gRPC addresses | `GRPC_AUTH_SERVICE_URL`, `GRPC_CHAT_SERVICE_URL`, `GRPC_DOCTOR_SERVICE_URL`, `GRPC_NOTIFICATION_SERVICE_URL`, `GRPC_PAYMENT_SERVICE_URL`, `GRPC_USER_SERVICE_URL` |
| Chat CORS | `CLIENT_URL` (chat service example) |
| Khalti | `KHALTI_SECRET_KEY`, `KHALTI_API_BASE_URL`, `KHALTI_WEBSITE_URL`, `KHALTI_RETURN_URL` (payment service example) |

Root and service examples overlap, so configure each process using its own `.env.example` as the source of truth. The repository also contains `migrations/config/.env.example` for Sequelize CLI configuration. Notification and email integrations may require additional credentials read by their implementation; check the service configuration before deployment.

## Install and run

```bash
npm install
# Copy .env.example to .env at the root and for each service you run.
npm run db:migrate
npm run db:seed
npm run dev
```

Run one workspace with `npm run dev:gateway`, `npm run dev:auth`, `npm run dev:user`, `npm run dev:doctor`, `npm run dev:chat`, `npm run dev:payment`, or `npm run dev:notification`. Production entry points are available as matching `npm run start:<service>` scripts.

The Gateway mounts REST endpoints under `/api/v1`; Swagger UI is served at `/api-docs` on the configured Gateway port. Database migration and seed commands are `npm run db:migrate`, `npm run db:seed`; undo commands are listed in the root `package.json`.

## Tests and lint

```bash
npm run lint
npm test --workspace=gateway
npm test --workspace=services/auth-service
npm test --workspace=services/user-service
npm test --workspace=services/doctor-service
npm test --workspace=services/chat_service
```

Check each workspace's `package.json` for its supported test command. Several service workspaces currently have no test script.

## Important flows

- Patients create appointments through the user API; payment confirmation is handled by the payment service.
- Doctor availability is managed by doctor-service and cached using Redis.
- Account registration and upcoming appointment reminders use RabbitMQ events consumed by notification-service.
- Chat rooms and message history are managed by chat-service, with Socket.IO for live delivery.
