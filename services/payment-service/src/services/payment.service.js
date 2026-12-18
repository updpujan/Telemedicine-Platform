import { randomUUID } from 'node:crypto';
import { Op, QueryTypes } from 'sequelize';
import { AppError } from '../../../../shared/utils/AppError.js';
import { createPagination } from '../../../../shared/utils/pagination.js';
import sequelize from '../../../../shared/config/database.js';
import logger from '../../../../shared/utils/logger.js';
import Payment from '../models/Payment.js';
import { toPaymentDTO, toPaymentHistoryItemDTO } from '../utils/paymentDto.js';

const ACTIVE_PAYMENT_STATUSES = ['INITIATED', 'PENDING'];

const KHALTI_STATUS_MAP = new Map([
  ['completed', 'COMPLETED'],
  ['pending', 'PENDING'],
  ['initiated', 'INITIATED'],
  ['refunded', 'REFUNDED'],
  ['expired', 'EXPIRED'],
  ['user canceled', 'CANCELLED'],
  ['canceled', 'CANCELLED'],
  ['cancelled', 'CANCELLED'],
  ['failed', 'FAILED'],
]);

const getPaymentConfig = () => {
  const { KHALTI_SECRET_KEY, KHALTI_API_BASE_URL, KHALTI_WEBSITE_URL, KHALTI_RETURN_URL } =
    process.env;

  if (!KHALTI_SECRET_KEY || !KHALTI_API_BASE_URL || !KHALTI_WEBSITE_URL || !KHALTI_RETURN_URL) {
    throw new AppError(13, 'Khalti payment configuration is incomplete');
  }

  return {
    secretKey: KHALTI_SECRET_KEY,
    apiBaseUrl: KHALTI_API_BASE_URL.replace(/\/+$/, ''),
    websiteUrl: KHALTI_WEBSITE_URL,
    returnUrl: KHALTI_RETURN_URL,
  };
};

const selectOne = async (sql, replacements, transaction = null) => {
  const rows = await sequelize.query(sql, {
    replacements,
    type: QueryTypes.SELECT,
    ...(transaction && { transaction }),
  });

  return rows[0] ?? null;
};

const selectMany = async (sql, replacements) =>
  sequelize.query(sql, {
    replacements,
    type: QueryTypes.SELECT,
  });

const toMapById = (rows) => new Map(rows.map((row) => [Number(row.id), row]));

const uniquePositiveIds = (values) => [
  ...new Set(values.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0)),
];

const getAppointmentStatus = async (appointmentId, transaction = null) => {
  const row = await selectOne(
    'SELECT status FROM appointments WHERE id = :appointmentId LIMIT 1',
    { appointmentId },
    transaction,
  );

  return row?.status ?? '';
};

const getAppointmentPaymentDetails = async (appointmentId, userId) => {
  const appointment = await selectOne(
    `SELECT id AS appointment_id, patient_id, doctor_id, package_id,
            status AS appointment_status, hold_expires_at
       FROM appointments
      WHERE id = :appointmentId
      LIMIT 1`,
    { appointmentId },
  );

  if (!appointment) {
    return null;
  }

  const patientProfile = await selectOne(
    'SELECT user_id FROM patient_profiles WHERE id = :patientId LIMIT 1',
    { patientId: appointment.patient_id },
  );

  if (!patientProfile || Number(patientProfile.user_id) !== Number(userId)) {
    return null;
  }

  const [pkg, user] = await Promise.all([
    selectOne(
      'SELECT title AS package_title, consultation_fee FROM doctor_packages WHERE id = :packageId LIMIT 1',
      {
        packageId: appointment.package_id,
      },
    ),
    selectOne(
      'SELECT id AS user_id, first_name, last_name, email, phone_number FROM users WHERE id = :userId LIMIT 1',
      {
        userId,
      },
    ),
  ]);

  if (!pkg || !user) {
    return null;
  }

  return {
    ...appointment,
    ...pkg,
    ...user,
  };
};

const setAppointmentCancelled = async (appointmentId, reason, transaction) => {
  await sequelize.query(
    `UPDATE appointments
        SET status = 'CANCELLED', cancellation_reason = :reason, hold_expires_at = NULL
      WHERE id = :appointmentId AND status = 'PENDING'`,
    {
      replacements: { appointmentId, reason },
      type: QueryTypes.UPDATE,
      transaction,
    },
  );
};

const createKhaltiPayment = async (payload, config) => {
  let response;

  try {
    response = await fetch(`${config.apiBaseUrl}/epayment/initiate/`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${config.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    logger.error('Khalti payment initialization request failed', {
      error: error.message,
    });

    throw new AppError(13, `Khalti payment initialization request failed: ${error.message}`);
  }

  let body;

  try {
    body = await response.json();
  } catch {
    logger.error('Khalti returned an invalid payment initialization response');

    throw new AppError(13, 'Khalti returned an invalid payment initialization response');
  }

  if (!response.ok) {
    const detail = body?.detail || body?.error_key || 'Khalti rejected the payment request';

    logger.error('Khalti rejected payment initialization', {
      statusCode: response.status,
      detail,
    });

    throw new AppError(13, `Khalti payment initialization failed: ${detail}`);
  }

  if (!body.pidx || !body.payment_url) {
    logger.error('Khalti response missing payment identifier or URL');

    throw new AppError(13, 'Khalti response did not include a payment identifier and URL');
  }

  return body;
};

export const initializePayment = async ({ appointment_id: appointmentId, user_id: userId }) => {
  const appointment = await getAppointmentPaymentDetails(appointmentId, userId);

  if (!appointment) {
    throw new AppError(5, 'Appointment not found for this user');
  }

  if (appointment.appointment_status !== 'PENDING') {
    throw new AppError(9, 'Only pending appointments can be paid');
  }

  const expiresAt = new Date(appointment.hold_expires_at);

  if (!appointment.hold_expires_at || expiresAt <= new Date()) {
    await setAppointmentCancelled(appointmentId, 'Payment hold expired', null);

    logger.warn('Payment initialization rejected because appointment hold expired', {
      appointmentId,
      userId,
    });

    throw new AppError(9, 'The appointment slot hold has expired; please book another slot');
  }

  const existingPayment = await Payment.findOne({
    where: { appointment_id: appointmentId },
  });

  if (existingPayment) {
    if (ACTIVE_PAYMENT_STATUSES.includes(existingPayment.status) && existingPayment.payment_url) {
      logger.info('Existing payment initialization returned', {
        appointmentId,
        paymentId: existingPayment.id,
      });

      return toPaymentDTO(existingPayment);
    }

    throw new AppError(9, 'This appointment payment can no longer be initialized');
  }

  let config;
  let amount;

  try {
    config = getPaymentConfig();
    amount = Math.round(Number(appointment.consultation_fee) * 100);

    if (!Number.isSafeInteger(amount) || amount <= 1000) {
      throw new AppError(3, 'Khalti requires the consultation amount to be greater than NPR 10');
    }
  } catch (error) {
    await setAppointmentCancelled(appointmentId, 'Payment could not be initialized', null);

    throw error;
  }

  const purchaseOrderId = `APPT-${appointmentId}-${randomUUID()}`;
  let payment;

  try {
    payment = await Payment.create({
      appointment_id: appointmentId,
      patient_id: appointment.patient_id,
      doctor_id: appointment.doctor_id,
      package_id: appointment.package_id,
      purchase_order_id: purchaseOrderId,
      amount,
      expires_at: expiresAt,
    });
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') {
      const concurrentPayment = await Payment.findOne({
        where: { appointment_id: appointmentId },
      });

      if (
        concurrentPayment &&
        ACTIVE_PAYMENT_STATUSES.includes(concurrentPayment.status) &&
        concurrentPayment.payment_url
      ) {
        return toPaymentDTO(concurrentPayment);
      }

      if (concurrentPayment && ACTIVE_PAYMENT_STATUSES.includes(concurrentPayment.status)) {
        throw new AppError(9, 'Payment initialization is already in progress for this appointment');
      }
    }

    await setAppointmentCancelled(appointmentId, 'Payment record could not be created', null);

    throw error;
  }

  try {
    const response = await createKhaltiPayment(
      {
        return_url: config.returnUrl,
        website_url: config.websiteUrl,
        amount,
        purchase_order_id: purchaseOrderId,
        purchase_order_name: appointment.package_title,
        customer_info: {
          name: `${appointment.first_name} ${appointment.last_name}`.trim(),
          email: appointment.email,
          ...(appointment.phone_number && {
            phone: appointment.phone_number,
          }),
        },
        product_details: [
          {
            identity: String(appointment.package_id),
            name: appointment.package_title,
            total_price: amount,
            quantity: 1,
            unit_price: amount,
          },
        ],
      },
      config,
    );

    if (expiresAt <= new Date()) {
      throw new AppError(9, 'The appointment slot hold expired during payment initialization');
    }

    await payment.update({
      pidx: response.pidx,
      payment_url: response.payment_url,
      gateway_response: response,
    });

    logger.info('Khalti payment initialized successfully', {
      paymentId: payment.id,
      appointmentId,
      userId,
    });
  } catch (error) {
    await sequelize.transaction(async (transaction) => {
      await payment.update(
        {
          status: 'FAILED',
          gateway_response: { error: error.message },
        },
        { transaction },
      );

      await setAppointmentCancelled(appointmentId, 'Payment initialization failed', transaction);
    });

    logger.error('Payment initialization failed', {
      paymentId: payment.id,
      appointmentId,
      error: error.message,
    });

    throw error;
  }

  return toPaymentDTO(await payment.reload());
};

const updatePaymentFromLookup = async (paymentId, lookupResponse) =>
  sequelize.transaction(async (transaction) => {
    const payment = await Payment.findByPk(paymentId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!payment) {
      throw new AppError(5, 'Payment not found');
    }

    if (payment.status === 'COMPLETED') {
      const appointmentStatus = await getAppointmentStatus(payment.appointment_id, transaction);

      return toPaymentDTO(payment, appointmentStatus);
    }

    const normalizedStatus = String(lookupResponse.status || '').toLowerCase();

    const status = KHALTI_STATUS_MAP.get(normalizedStatus);

    if (!status) {
      throw new AppError(
        13,
        `Khalti returned an unsupported payment status: ${lookupResponse.status}`,
      );
    }

    const update = {
      status,
      transaction_id: lookupResponse.transaction_id || null,
      gateway_response: lookupResponse,
    };

    if (status === 'COMPLETED') {
      update.paid_at = new Date();
    }

    await payment.update(update, { transaction });

    if (status === 'COMPLETED') {
      const [appointment] = await sequelize.query(
        `SELECT id, status, hold_expires_at
           FROM appointments
          WHERE id = :appointmentId
          FOR UPDATE`,
        {
          replacements: {
            appointmentId: payment.appointment_id,
          },
          type: QueryTypes.SELECT,
          transaction,
        },
      );

      if (!appointment) {
        throw new AppError(5, 'Appointment not found');
      }

      const now = new Date();
      const isExpired = new Date(appointment.hold_expires_at) <= now;

      if (appointment.status === 'PENDING') {
        if (isExpired) {
          await sequelize.query(
            `UPDATE appointments
                SET status = 'CANCELLED',
                    cancellation_reason = 'Payment completed after the appointment hold expired',
                    hold_expires_at = NULL
              WHERE id = :appointmentId
                AND status = 'PENDING'`,
            {
              replacements: {
                appointmentId: payment.appointment_id,
              },
              type: QueryTypes.UPDATE,
              transaction,
            },
          );

          logger.warn('Payment completed after appointment hold expired', {
            paymentId: payment.id,
            appointmentId: payment.appointment_id,
          });
        } else {
          await sequelize.query(
            `UPDATE appointments
                SET status = 'CONFIRMED',
                    hold_expires_at = NULL
              WHERE id = :appointmentId
                AND status = 'PENDING'`,
            {
              replacements: {
                appointmentId: payment.appointment_id,
              },
              type: QueryTypes.UPDATE,
              transaction,
            },
          );

          await sequelize.query(
            `INSERT IGNORE INTO chat_rooms (appointment_id, status, created_at, updated_at)
             VALUES (:appointmentId, 'SCHEDULED', NOW(), NOW())`,
            {
              replacements: {
                appointmentId: payment.appointment_id,
              },
              type: QueryTypes.INSERT,
              transaction,
            },
          );

          logger.info('Appointment confirmed after successful payment', {
            paymentId: payment.id,
            appointmentId: payment.appointment_id,
          });
        }
      }
    } else if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(status)) {
      await setAppointmentCancelled(
        payment.appointment_id,
        `Payment ${status.toLowerCase()}`,
        transaction,
      );

      logger.warn('Payment failed or cancelled', {
        paymentId: payment.id,
        appointmentId: payment.appointment_id,
        status,
      });
    }

    const appointmentStatus = await getAppointmentStatus(payment.appointment_id, transaction);

    logger.info('Payment status updated successfully', {
      paymentId: payment.id,
      appointmentId: payment.appointment_id,
      status,
    });

    return toPaymentDTO(payment, appointmentStatus);
  });

export const verifyPayment = async (pidx) => {
  if (!pidx) {
    throw new AppError(3, 'Khalti payment identifier (pidx) is required');
  }

  const payment = await Payment.findOne({
    where: { pidx: pidx },
  });

  if (!payment) {
    throw new AppError(5, 'Payment not found');
  }

  if (payment.status === 'COMPLETED') {
    const appointmentStatus = await getAppointmentStatus(payment.appointment_id);

    return toPaymentDTO(payment, appointmentStatus);
  }

  const config = getPaymentConfig();
  let response;

  try {
    response = await fetch(`${config.apiBaseUrl}/epayment/lookup/`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${config.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pidx }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    logger.error('Khalti payment verification request failed', {
      paymentId: payment.id,
      error: error.message,
    });

    throw new AppError(13, `Khalti payment verification request failed: ${error.message}`);
  }

  let result;

  try {
    result = await response.json();
  } catch {
    logger.error('Khalti returned an invalid payment verification response', {
      paymentId: payment.id,
    });

    throw new AppError(13, 'Khalti returned an invalid payment verification response');
  }

  if (!response.ok) {
    logger.error('Khalti payment verification failed', {
      paymentId: payment.id,
      statusCode: response.status,
    });

    throw new AppError(13, result?.detail || 'Khalti payment verification failed');
  }

  if (result.pidx !== payment.pidx || Number(result.total_amount) !== payment.amount) {
    logger.error('Khalti payment verification details mismatch', {
      paymentId: payment.id,
    });

    throw new AppError(13, 'Khalti payment details do not match the stored transaction');
  }

  const verifiedPayment = await updatePaymentFromLookup(payment.id, result);

  logger.info('Payment verification completed', {
    paymentId: payment.id,
    appointmentId: payment.appointment_id,
    status: verifiedPayment.status,
  });

  return verifiedPayment;
};

export const getPaymentHistory = async ({
  user_id: userId,
  role,
  status,
  from_date: fromDate,
  to_date: toDate,
  limit = 20,
  offset = 0,
}) => {
  const where = {};

  // 1. Filter payment history according to user role.
  if (role === 'PATIENT') {
    const [profile] = await sequelize.query(
      `SELECT id
         FROM patient_profiles
        WHERE user_id = :userId`,
      {
        replacements: { userId },
        type: QueryTypes.SELECT,
      },
    );

    if (!profile) {
      throw new AppError(5, 'Patient profile not found');
    }

    where.patient_id = profile.id;
  } else if (role === 'DOCTOR') {
    const [profile] = await sequelize.query(
      `SELECT id
         FROM doctor_profiles
        WHERE user_id = :userId`,
      {
        replacements: { userId },
        type: QueryTypes.SELECT,
      },
    );

    if (!profile) {
      throw new AppError(5, 'Doctor profile not found');
    }

    where.doctor_id = profile.id;
  } else if (role !== 'ADMIN') {
    throw new AppError(7, 'This role cannot view payment history');
  }

  // 2. Filter by payment status.
  if (status && status !== 'ALL') {
    const allowedStatuses = [
      'INITIATED',
      'PENDING',
      'COMPLETED',
      'FAILED',
      'CANCELLED',
      'EXPIRED',
      'REFUNDED',
    ];

    if (!allowedStatuses.includes(status)) {
      throw new AppError(3, 'Invalid payment status filter');
    }

    where.status = status;
  }

  // 3. Filter by payment creation date.
  if (fromDate || toDate) {
    where.created_at = {};

    if (fromDate) {
      where.created_at[Op.gte] = new Date(`${fromDate}T00:00:00.000Z`);
    }

    if (toDate) {
      where.created_at[Op.lte] = new Date(`${toDate}T23:59:59.999Z`);
    }
  }

  // 4. Retrieve payment records with pagination using the Payment model.
  const { count, rows } = await Payment.findAndCountAll({
    where,
    order: [['created_at', 'DESC']],
    limit,
    offset,
  });

  const payments = [];

  // 5. Retrieve related appointment, package, and patient details.
  if (rows.length > 0) {
    const appointmentIds = uniquePositiveIds(rows.map((p) => p.appointment_id));

    const packageIds = uniquePositiveIds(rows.map((p) => p.package_id));

    const patientIds = uniquePositiveIds(rows.map((p) => p.patient_id));

    const [appointments, packages, patientProfiles] = await Promise.all([
      appointmentIds.length > 0
        ? selectMany(
            'SELECT id, status, appointment_date, start_time, end_time FROM appointments WHERE id IN (:appointmentIds)',
            { appointmentIds },
          )
        : [],

      packageIds.length > 0
        ? selectMany('SELECT id, title FROM doctor_packages WHERE id IN (:packageIds)', {
            packageIds,
          })
        : [],

      patientIds.length > 0
        ? selectMany('SELECT id, user_id FROM patient_profiles WHERE id IN (:patientIds)', {
            patientIds,
          })
        : [],
    ]);

    const userIds = uniquePositiveIds(patientProfiles.map((p) => p.user_id));

    const users =
      userIds.length > 0
        ? await selectMany('SELECT id, first_name, last_name FROM users WHERE id IN (:userIds)', {
            userIds,
          })
        : [];

    const appointmentMap = toMapById(appointments);
    const packageMap = toMapById(packages);
    const patientProfileMap = toMapById(patientProfiles);
    const userMap = toMapById(users);

    for (const payment of rows) {
      const appointment = appointmentMap.get(Number(payment.appointment_id));

      const pkg = packageMap.get(Number(payment.package_id));

      const patientProfile = patientProfileMap.get(Number(payment.patient_id));

      const patientUser = userMap.get(Number(patientProfile?.user_id));

      payments.push(
        toPaymentHistoryItemDTO(payment, {
          appointment,
          pkg,
          patientUser,
        }),
      );
    }
  }

  logger.info('Payment history retrieved successfully', {
    userId,
    role,
    status: status || 'ALL',
    resultCount: payments.length,
    totalCount: count,
  });

  // 6. Return payment history and centralized pagination.
  return {
    payments,
    pagination: createPagination(count, payments, limit, offset),
  };
};

const PAYMENT_EXPIRY_BATCH_SIZE = 100;
let expirationJobRunning = false;

export const expireStalePayments = async () => {
  if (expirationJobRunning) return 0;
  expirationJobRunning = true;
  const now = new Date();
  let expiredCount = 0;
  try {
    while (true) {
      const expiredIds = await Payment.findAll({
        attributes: ['id'],
        where: {
          status: { [Op.in]: ACTIVE_PAYMENT_STATUSES },
          expires_at: { [Op.lte]: now },
        },
        order: [
          ['expires_at', 'ASC'],
          ['id', 'ASC'],
        ],
        limit: PAYMENT_EXPIRY_BATCH_SIZE,
      });

      if (!expiredIds.length) break;

      for (const { id } of expiredIds) {
        await sequelize.transaction(async (transaction) => {
          const payment = await Payment.findByPk(id, {
            transaction,
            lock: transaction.LOCK.UPDATE,
          });

          if (
            !payment ||
            !ACTIVE_PAYMENT_STATUSES.includes(payment.status) ||
            new Date(payment.expires_at) > now
          )
            return;

          await payment.update({ status: 'EXPIRED' }, { transaction });
          await setAppointmentCancelled(
            payment.appointment_id,
            'Payment hold expired',
            transaction,
          );
          expiredCount++;
          logger.info('Stale payment expired', {
            paymentId: payment.id,
            appointmentId: payment.appointment_id,
          });
        });
      }

      if (expiredIds.length < PAYMENT_EXPIRY_BATCH_SIZE) break;
    }

    if (expiredCount > 0)
      logger.info('Stale payment expiration process completed', { expiredCount });
    return expiredCount;
  } finally {
    expirationJobRunning = false;
  }
};
