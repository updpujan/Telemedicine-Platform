import { after, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import { io as createClient } from 'socket.io-client';

const JWT_SECRET = 'test-chat-jwt-secret';
const REFRESH_SECRET = 'test-chat-refresh-secret';
process.env.JWT_SECRET = JWT_SECRET;
process.env.REFRESH_TOKEN_SECRET = REFRESH_SECRET;
process.env.CLIENT_URL = 'http://localhost:5173';

let mockAppointment;
let mockRoom;
let nextMessageId = 1;

const chatRoomRepoMock = {
  findAppointmentWithParticipants: mock.fn(async (id) =>
    mockAppointment && Number(id) === mockAppointment.id ? mockAppointment : null,
  ),
  findOrCreateActiveRoom: mock.fn(async () => mockRoom),
  findByAppointmentId: mock.fn(async () => mockRoom),
  markClosed: mock.fn(async () => mockRoom),
};

const chatMessageRepoMock = {
  create: mock.fn(async ({ chat_room_id, sender_id, content }) => ({
    id: nextMessageId++,
    chat_room_id,
    sender_id,
    content,
    created_at: new Date(),
    updated_at: new Date(),
  })),
  findByChatRoomId: mock.fn(async () => ({ count: 0, rows: [] })),
};

const socketsIndexUrl = new URL('../sockets/index.js', import.meta.url);
mock.module(new URL('../repositories/chatRoom.repo.js', socketsIndexUrl).href, {
  exports: { default: chatRoomRepoMock },
});
mock.module(new URL('../repositories/chatMessage.repo.js', socketsIndexUrl).href, {
  exports: { default: chatMessageRepoMock },
});

const { default: initializeSockets } = await import(socketsIndexUrl.href);
const { isUserOnline, getUserSocketIds, clearOnlineUsers } = await import(
  new URL('../sockets/onlineUsers.js', import.meta.url).href
);
const { sendNotificationToUser } = await import(
  new URL('../sockets/notificationEmitter.js', import.meta.url).href
);

const signAccess = (payload) => jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
const signExpired = (payload) =>
  jwt.sign({ ...payload, exp: Math.floor(Date.now() / 1000) - 60 }, JWT_SECRET);
const signRefresh = (payload) => jwt.sign(payload, REFRESH_SECRET, { expiresIn: '7d' });

let httpServer;
let ioServer;
let baseUrl;
const activeClients = [];

const connectWithHeaders = (extraHeaders = {}) =>
  new Promise((resolve, reject) => {
    const client = createClient(baseUrl, {
      transports: ['websocket'],
      autoConnect: false,
      reconnection: false,
      extraHeaders,
    });
    activeClients.push(client);

    client.once('connect', () => resolve(client));
    client.once('connect_error', (err) => reject(err));
    client.connect();
  });

const connectWithCookie = (cookieHeader) =>
  connectWithHeaders(cookieHeader ? { Cookie: cookieHeader } : {});

const connectWithBearer = (token) =>
  connectWithHeaders(token ? { Authorization: `Bearer ${token}` } : {});

const emitAck = (client, event, payload) =>
  new Promise((resolve) => {
    client.emit(event, payload, (response) => resolve(response));
  });

const formatNepalDate = (date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const v = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    date: `${v.year}-${v.month}-${v.day}`,
    time: `${v.hour}:${v.minute}:${v.second}`,
  };
};

before(async () => {
  httpServer = http.createServer();
  ioServer = initializeSockets(httpServer);
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  for (const client of activeClients) {
    client.disconnect();
  }
  await new Promise((resolve) => ioServer.close(resolve));
});

beforeEach(() => {
  for (const client of activeClients.splice(0)) {
    client.disconnect();
  }
  clearOnlineUsers();
  nextMessageId = 1;

  const now = Date.now();
  const start = formatNepalDate(new Date(now - 2 * 60 * 1000));
  const end = formatNepalDate(new Date(now + 25 * 60 * 1000));

  mockAppointment = {
    id: 10,
    patient_id: 2,
    doctor_id: 3,
    patient_user_id: 101,
    doctor_user_id: 202,
    appointment_date: start.date,
    start_time: start.time,
    end_time: end.time,
    status: 'CONFIRMED',
  };

  mockRoom = {
    id: 50,
    appointment_id: 10,
    status: 'ACTIVE',
    started_at: new Date(),
    ended_at: null,
    created_at: new Date(),
    updated_at: new Date(),
  };

  for (const fn of Object.values(chatRoomRepoMock)) fn.mock.resetCalls();
  for (const fn of Object.values(chatMessageRepoMock)) fn.mock.resetCalls();
});

describe('Socket.IO Authentication', () => {
  it('accepts connection with Bearer access token or accessToken cookie', async () => {
    const token = signAccess({ userId: 101, role: 'PATIENT' });
    const bearerClient = await connectWithBearer(token);
    assert.equal(bearerClient.connected, true);

    const cookieClient = await connectWithCookie(`accessToken=${token}`);
    assert.equal(cookieClient.connected, true);
  });

  it('rejects missing, invalid, expired, and refresh tokens', async () => {
    await assert.rejects(connectWithCookie(''));
    await assert.rejects(connectWithBearer('not-a-jwt'));
    await assert.rejects(connectWithBearer(signExpired({ userId: 101, role: 'PATIENT' })));
    await assert.rejects(connectWithBearer(signRefresh({ userId: 101, role: 'PATIENT' })));
    await assert.rejects(
      connectWithCookie(`refreshToken=${signRefresh({ userId: 101, role: 'PATIENT' })}`),
    );
  });
});

describe('Socket.IO Chat Rooms & Messages', () => {
  it('allows patient & doctor to join and exchange messages only with each other', async () => {
    const patient = await connectWithCookie(
      `accessToken=${signAccess({ userId: 101, role: 'PATIENT' })}`,
    );
    const doctor = await connectWithCookie(
      `accessToken=${signAccess({ userId: 202, role: 'DOCTOR' })}`,
    );
    const outsider = await connectWithCookie(
      `accessToken=${signAccess({ userId: 303, role: 'PATIENT' })}`,
    );

    const pJoin = await emitAck(patient, 'chat:join', { appointmentId: 10 });
    const dJoin = await emitAck(doctor, 'chat:join', { appointmentId: 10 });
    const oJoin = await emitAck(outsider, 'chat:join', { appointmentId: 10 });

    assert.equal(pJoin.ok, true);
    assert.equal(dJoin.ok, true);
    assert.equal(oJoin.ok, false);

    let outsiderReceived = false;
    outsider.on('chat:message', () => {
      outsiderReceived = true;
    });

    let patientReceivedSelf = false;
    patient.on('chat:message', () => {
      patientReceivedSelf = true;
    });

    const doctorMessagePromise = new Promise((resolve) => {
      doctor.once('chat:message', resolve);
    });

    const sendAck = await emitAck(patient, 'chat:send', {
      appointmentId: 10,
      sender_id: 999, // spoofed sender_id must be ignored
      content: 'Hello Doctor',
    });

    const receivedByDoctor = await doctorMessagePromise;
    assert.equal(sendAck.ok, true);
    assert.equal(sendAck.message, 'Message sent successfully');
    assert.equal(receivedByDoctor.data.content, 'Hello Doctor');
    assert.equal(chatMessageRepoMock.create.mock.calls.at(-1).arguments[0].sender_id, 101);
    assert.equal(patientReceivedSelf, false);
    assert.equal(outsiderReceived, false);

    // Empty message rejected
    const emptyAck = await emitAck(patient, 'chat:send', { appointmentId: 10, content: '   ' });
    assert.equal(emptyAck.ok, false);

    // Leave room without disconnecting
    const leaveAck = await emitAck(doctor, 'chat:leave', { appointmentId: 10 });
    assert.equal(leaveAck.ok, true);
    assert.equal(doctor.connected, true);
  });

  it('rejects unconfirmed or outside-window appointments', async () => {
    const patient = await connectWithCookie(
      `accessToken=${signAccess({ userId: 101, role: 'PATIENT' })}`,
    );

    mockAppointment.status = 'PENDING';
    const pendingAck = await emitAck(patient, 'chat:join', { appointmentId: 10 });
    assert.equal(pendingAck.ok, false);

    mockAppointment.status = 'CONFIRMED';
    const past = formatNepalDate(new Date(Date.now() - 60 * 60 * 1000));
    const pastEnd = formatNepalDate(new Date(Date.now() - 30 * 60 * 1000));
    mockAppointment.appointment_date = past.date;
    mockAppointment.start_time = past.time;
    mockAppointment.end_time = pastEnd.time;

    const endedAck = await emitAck(patient, 'chat:join', { appointmentId: 10 });
    assert.equal(endedAck.ok, false);
  });

  it('saves message to DB even when recipient is offline, and rejects non-ACTIVE rooms', async () => {
    const patient = await connectWithBearer(signAccess({ userId: 101, role: 'PATIENT' }));
    await emitAck(patient, 'chat:join', { appointmentId: 10 });

    const offlineAck = await emitAck(patient, 'chat:send', {
      appointmentId: 10,
      content: 'Message while doctor offline',
    });
    assert.equal(offlineAck.ok, true);
    assert.equal(chatMessageRepoMock.create.mock.callCount(), 1);

    mockRoom.status = 'SCHEDULED';
    const scheduledAck = await emitAck(patient, 'chat:join', { appointmentId: 10 });
    assert.equal(scheduledAck.ok, false);
    assert.match(scheduledAck.message, /not active/i);

    mockRoom.status = 'CLOSED';
    const closedAck = await emitAck(patient, 'chat:join', { appointmentId: 10 });
    assert.equal(closedAck.ok, false);
    assert.match(closedAck.message, /closed/i);
  });
});

describe('Online Users & Notification Socket Infrastructure', () => {
  it('tracks multi-socket users and delivers notifications to all active sockets', async () => {
    const token = signAccess({ userId: 101, role: 'PATIENT' });
    const tab1 = await connectWithCookie(`accessToken=${token}`);
    const tab2 = await connectWithCookie(`accessToken=${token}`);

    assert.equal(isUserOnline(101), true);
    assert.equal(getUserSocketIds(101).length, 2);

    const p1 = new Promise((resolve) => tab1.once('notification:new', resolve));
    const p2 = new Promise((resolve) => tab2.once('notification:new', resolve));

    const sent = await sendNotificationToUser(101, { title: 'Test', body: 'Hello' });
    assert.equal(sent, true);

    const [n1, n2] = await Promise.all([p1, p2]);
    assert.equal(n1.title, 'Test');
    assert.equal(n2.title, 'Test');

    // Disconnecting one tab keeps user online
    tab1.disconnect();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(isUserOnline(101), true);
    assert.equal(getUserSocketIds(101).length, 1);

    // Disconnecting last tab marks user offline
    tab2.disconnect();
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(isUserOnline(101), false);
    assert.equal(await sendNotificationToUser(101, { title: 'Offline' }), false);
  });
});
