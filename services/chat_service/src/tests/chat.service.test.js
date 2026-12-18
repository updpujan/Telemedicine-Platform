import { beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

let mockAppointment;
let mockRoom;
let mockDoctorOwnedRoom;
let mockUserChatRoomsResult;
let mockCreatedMessage;
let mockHistoryResult;

const chatRoomRepoMock = {
  findAppointmentWithParticipants: mock.fn(async () => mockAppointment),
  findOrCreateActiveRoom: mock.fn(async () => mockRoom),
  findByAppointmentId: mock.fn(async () => mockRoom),
  findUserChatRooms: mock.fn(async () => mockUserChatRoomsResult),
  findChatRoomWithDoctorPackage: mock.fn(async () => mockDoctorOwnedRoom),
  markActive: mock.fn(async (id, startedAt) => ({
    ...mockRoom,
    id,
    status: 'ACTIVE',
    started_at: startedAt,
  })),
  markClosed: mock.fn(async (id, endedAt) => ({
    ...mockRoom,
    id,
    status: 'CLOSED',
    ended_at: endedAt,
  })),
};

const chatMessageRepoMock = {
  create: mock.fn(async (payload) => ({ ...mockCreatedMessage, ...payload })),
  findByChatRoomId: mock.fn(async () => mockHistoryResult),
};

const roomServiceUrl = new URL('../services/chatRoomService.js', import.meta.url);
const messageServiceUrl = new URL('../services/chatMessageService.js', import.meta.url);

mock.module(new URL('../repositories/chatRoom.repo.js', roomServiceUrl).href, {
  exports: { default: chatRoomRepoMock },
});
mock.module(new URL('../repositories/chatMessage.repo.js', messageServiceUrl).href, {
  exports: { default: chatMessageRepoMock },
});

const {
  joinAppointmentChatRoom,
  getChatRoomDetails,
  getUserChatRooms,
  startChatRoom,
  endChatRoom,
} = await import(roomServiceUrl.href);
const { sendChatMessage, getChatHistory } = await import(messageServiceUrl.href);

// 2026-12-11 10:00:00 to 10:30:00 Nepal time (+05:45)
const START_MS = Date.parse('2026-12-11T10:00:00+05:45');
const FIVE_MIN_BEFORE_MS = START_MS - 5 * 60 * 1000;
const DURING_MS = START_MS + 10 * 60 * 1000;
const END_MS = Date.parse('2026-12-11T10:30:00+05:45');

beforeEach(() => {
  mockAppointment = {
    id: 10,
    patient_id: 2,
    doctor_id: 3,
    patient_user_id: 101,
    doctor_user_id: 202,
    appointment_date: '2026-12-11',
    start_time: '10:00:00',
    end_time: '10:30:00',
    status: 'CONFIRMED',
  };

  mockRoom = {
    id: 50,
    appointment_id: 10,
    status: 'ACTIVE',
    started_at: new Date(FIVE_MIN_BEFORE_MS),
    ended_at: null,
    created_at: new Date(FIVE_MIN_BEFORE_MS),
    updated_at: new Date(FIVE_MIN_BEFORE_MS),
  };

  mockDoctorOwnedRoom = {
    id: 50,
    appointment_id: 10,
    room_status: 'SCHEDULED',
    started_at: null,
    ended_at: null,
    created_at: new Date(FIVE_MIN_BEFORE_MS),
    updated_at: new Date(FIVE_MIN_BEFORE_MS),
    doctor_id: 3,
    package_doctor_profile_id: 3,
    doctor_user_id: 202,
    appointment_date: '2026-12-11',
    start_time: '10:00:00',
    end_time: '10:30:00',
    appointment_status: 'CONFIRMED',
  };

  mockCreatedMessage = {
    id: 99,
    created_at: new Date(DURING_MS),
    updated_at: new Date(DURING_MS),
  };

  mockHistoryResult = {
    count: 1,
    rows: [
      {
        id: 99,
        chat_room_id: 50,
        sender_id: 101,
        content: 'Hello doctor',
        created_at: new Date(DURING_MS),
        updated_at: new Date(DURING_MS),
      },
    ],
  };

  mockUserChatRoomsResult = {
    count: 2,
    rows: [
      {
        id: 50,
        appointment_id: 10,
        package_name: 'General Consultation',
        patient_name: 'Hari KC',
        doctor_name: 'Dr. Sita Sharma',
        room_status: 'ACTIVE',
        appointment_status: 'CONFIRMED',
        appointment_date: '2026-12-11',
        start_time: '10:00:00',
        end_time: '10:30:00',
      },
      {
        id: 0,
        appointment_id: 11,
        package_name: 'Follow-up Care',
        patient_name: 'Hari KC',
        doctor_name: 'Dr. Ram Thapa',
        room_status: null,
        appointment_status: 'COMPLETED',
        appointment_date: '2026-12-10',
        start_time: '09:00:00',
        end_time: '09:30:00',
      },
    ],
  };

  for (const fn of Object.values(chatRoomRepoMock)) fn.mock.resetCalls();
  for (const fn of Object.values(chatMessageRepoMock)) fn.mock.resetCalls();
});

describe('chatRoomService', () => {
  it('allows patient and doctor to join when room is ACTIVE (Nepal time)', async () => {
    const patientJoin = await joinAppointmentChatRoom(10, 101, FIVE_MIN_BEFORE_MS);
    assert.equal(patientJoin.chatRoom.id, 50);

    const doctorJoin = await joinAppointmentChatRoom(10, 202, DURING_MS);
    assert.equal(doctorJoin.chatRoom.id, 50);
  });

  it('rejects joining when room is SCHEDULED or CLOSED', async () => {
    mockRoom.status = 'SCHEDULED';
    await assert.rejects(
      joinAppointmentChatRoom(10, 101, DURING_MS),
      (err) => err.statusCode === 7 && /not active/i.test(err.message),
    );

    mockRoom.status = 'CLOSED';
    await assert.rejects(
      joinAppointmentChatRoom(10, 101, DURING_MS),
      (err) => err.statusCode === 7 && /closed/i.test(err.message),
    );
  });

  it('rejects unrelated user', async () => {
    await assert.rejects(
      joinAppointmentChatRoom(10, 999, DURING_MS),
      (err) => err.statusCode === 7 && /not authorized/i.test(err.message),
    );
  });

  it('rejects missing appointment', async () => {
    mockAppointment = null;
    await assert.rejects(
      joinAppointmentChatRoom(10, 101, DURING_MS),
      (err) => err.statusCode === 5 && /not found/i.test(err.message),
    );
  });

  it('rejects unconfirmed appointment', async () => {
    mockAppointment.status = 'PENDING';
    await assert.rejects(
      joinAppointmentChatRoom(10, 101, DURING_MS),
      (err) => err.statusCode === 7 && /confirmed/i.test(err.message),
    );
  });

  it('rejects joining after appointment end time', async () => {
    await assert.rejects(
      joinAppointmentChatRoom(10, 101, END_MS + 1),
      (err) => err.statusCode === 7 && /ended/i.test(err.message),
    );
  });

  it('marks room closed in getChatRoomDetails after appointment ends', async () => {
    const room = await getChatRoomDetails(10, 101, END_MS + 60_000);
    assert.equal(room.status, 'CLOSED');
    assert.equal(chatRoomRepoMock.markClosed.mock.callCount(), 1);
  });

  it('returns paginated user chat rooms with package_name, doctor_name, starts_at, and ends_at', async () => {
    const result = await getUserChatRooms({
      userId: 101,
      limit: 10,
      offset: 0,
      nowMs: DURING_MS,
    });

    assert.equal(result.chat_rooms.length, 2);
    assert.deepEqual(result.chat_rooms[0], {
      id: 50,
      appointment_id: 10,
      package_name: 'General Consultation',
      patient_name: 'Hari KC',
      doctor_name: 'Dr. Sita Sharma',
      status: 'ACTIVE',
      appointment_status: 'CONFIRMED',
      starts_at: '2026-12-11T10:00:00+05:45',
      ends_at: '2026-12-11T10:30:00+05:45',
    });
    assert.equal(result.chat_rooms[1].status, 'CLOSED');
    assert.equal(result.pagination.total, 2);
  });

  it('allows owning doctor to start within 10 mins before start_time and rejects earlier or mismatched package', async () => {
    const tenMinBefore = START_MS - 10 * 60 * 1000;
    const started = await startChatRoom({ chatRoomId: 50, userId: 202, nowMs: tenMinBefore });
    assert.equal(started.status, 'ACTIVE');
    assert.equal(chatRoomRepoMock.markActive.mock.callCount(), 1);

    await assert.rejects(
      startChatRoom({ chatRoomId: 50, userId: 202, nowMs: tenMinBefore - 1 }),
      (err) => err.statusCode === 7 && /10 minutes/i.test(err.message),
    );

    mockDoctorOwnedRoom.package_doctor_profile_id = 999;
    await assert.rejects(
      startChatRoom({ chatRoomId: 50, userId: 202, nowMs: tenMinBefore }),
      (err) => err.statusCode === 7 && /not authorized/i.test(err.message),
    );
  });

  it('allows owning doctor to end chat room at any time', async () => {
    mockDoctorOwnedRoom.room_status = 'ACTIVE';
    const ended = await endChatRoom({ chatRoomId: 50, userId: 202, nowMs: END_MS });
    assert.equal(ended.status, 'CLOSED');
    assert.equal(chatRoomRepoMock.markClosed.mock.callCount(), 1);
  });
});

describe('chatMessageService', () => {
  it('validates, persists, and returns saved message with authenticated senderUserId', async () => {
    const saved = await sendChatMessage({
      appointmentId: 10,
      senderUserId: 101,
      content: '  Hello doctor  ',
      nowMs: DURING_MS,
    });

    assert.equal(saved.id, 99);
    assert.equal(saved.sender_id, 101);
    assert.equal(saved.sender_role, 'PATIENT');
    assert.equal(saved.is_mine, true);
    assert.equal(saved.content, 'Hello doctor');
    assert.equal(chatMessageRepoMock.create.mock.callCount(), 1);
  });

  it('rejects empty messages', async () => {
    await assert.rejects(
      sendChatMessage({ appointmentId: 10, senderUserId: 101, content: '   ', nowMs: DURING_MS }),
      (err) => err.statusCode === 3 && /empty/i.test(err.message),
    );
    assert.equal(chatMessageRepoMock.create.mock.callCount(), 0);
  });

  it('returns paginated chronological chat history for participants', async () => {
    const history = await getChatHistory({ appointmentId: 10, userId: 202, limit: 10, offset: 0 });
    assert.equal(history.messages.length, 1);
    assert.equal(history.messages[0].sender_role, 'PATIENT');
    assert.equal(history.messages[0].is_mine, false);
    assert.equal(history.pagination.total, 1);
    assert.equal(history.pagination.hasNextPage, false);
  });
});
