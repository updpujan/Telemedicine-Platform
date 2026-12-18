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

Use a Node.js version compatible with the dependencies and npm workspaces, plus MySQL and the infrastructure required by the enabled services (RabbitMQ and Redis). Each process loads its own dotenv file: copy `gateway/.env.example` to `gateway/.env`, each service's `.env.example` to that service's `.env`, and `migrations/config/.env.example` to `migrations/config/.env` when using Sequelize CLI. The root `.env.example` is a reference of the platform-wide variables and is not loaded automatically. Supply environment-specific credentials and do not commit populated `.env` files.

The checked-in examples define these variable names (the examples do not specify usable deployment values):

| Purpose | Variables shown in examples |
|---|---|
| Database | `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_DIALECT` |
| Tokens | `JWT_SECRET`, `JWT_EXPIRES_IN`, `REFRESH_TOKEN_SECRET`, `REFRESH_TOKEN_EXPIRES_IN` |
| Service listeners | `GATEWAY_PORT`, `AUTH_SERVICE_PORT`, `CHAT_SERVICE_PORT`, `DOCTOR_SERVICE_PORT`; Notification, Payment, and User expose gRPC listeners only |
| gRPC addresses | `GRPC_AUTH_SERVICE_URL`, `GRPC_CHAT_SERVICE_URL`, `GRPC_DOCTOR_SERVICE_URL`, `GRPC_NOTIFICATION_SERVICE_URL`, `GRPC_PAYMENT_SERVICE_URL`, `GRPC_USER_SERVICE_URL` |
| Messaging and email | `RABBITMQ_URL`; `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, `EMAILJS_PRIVATE_KEY` |
| Optional integrations | `REDIS_URL` (Doctor Service has a localhost default), `CLIENT_URL` (Chat Service has a localhost default), `NODE_ENV` |
| Khalti | `KHALTI_SECRET_KEY`, `KHALTI_API_BASE_URL`, `KHALTI_WEBSITE_URL`, `KHALTI_RETURN_URL` |
| Admin seeder | `ADMIN_EMAIL`, `ADMIN_PASSWORD` (required only when seeding the admin); `ADMIN_FIRST_NAME` and `ADMIN_LAST_NAME` are optional |

The Notification Service binds its gRPC server at `GRPC_NOTIFICATION_SERVICE_URL`; it does not use a separate `PORT` or `NOTIFICATION_SERVICE_PORT`. The service-specific examples list only variables used by that process. Values such as credentials and external integration URLs are placeholders and must be replaced before use.

RabbitMQ consumers use `RABBITMQ_MAX_RETRIES` (default `5`) and `RABBITMQ_RETRY_DELAY_MS` (default `5000`). Failed notification events are confirmed into durable retry queues before the original delivery is acknowledged. Invalid or exhausted messages are routed to durable `notification.welcome-email.dead` and `notification.appointment-reminder.dead` queues via `telemedicine.events.dead`. Inspect them with RabbitMQ management tooling; replay only after correcting the cause, by republishing the original body to `telemedicine.events` with routing key `user.registered` or `appointment.reminder`.

## Install and run

```bash
npm install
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

## Important flows

- Patients create appointments through the user API; payment confirmation is handled by the payment service.
- Doctor availability is managed by doctor-service and cached using Redis.
- Account registration and upcoming appointment reminders use RabbitMQ events consumed by notification-service.
- Chat rooms and message history are managed by chat-service, with Socket.IO for live delivery.
