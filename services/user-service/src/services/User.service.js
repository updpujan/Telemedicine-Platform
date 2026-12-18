import sequelize from '../../../../shared/config/database.js';
import { AppError } from '../../../../shared/utils/AppError.js';
import { createPagination } from '../../../../shared/utils/pagination.js';
import { User, UserProfile, UserDeletionRequest } from '../models/index.js';
import UserRepository from '../repository/User.repo.js';
import { revokeUserRefreshTokens } from '../grpc/clients/auth.client.js';
import notificationClient from '../grpc/clients/notification.client.js';
import logger from '../../../../shared/utils/logger.js';

const sendNotification = (request) =>
  new Promise((resolve, reject) => {
    notificationClient.createNotification(request, (error, response) => {
      if (error) return reject(error);
      resolve(response);
    });
  });

const userProfileDTO = (user) => {
  const data = user.toJSON();
  const { password: _password, userProfile, ...account } = data;

  return {
    ...account,
    first_name: account.first_name || '',
    last_name: account.last_name || '',
    email: account.email || '',
    phone_number: account.phone_number || '',
    role: account.role || '',
    account_status: account.account_status || '',
    user_id: account.id,
    user_profile_id: userProfile?.id || 0,
    date_of_birth: userProfile?.date_of_birth || '',
    gender: userProfile?.gender || '',
    address: userProfile?.address || '',
    profile_exists: Boolean(userProfile),
  };
};

export const getAllUsers = async (request) => {
  try {
    const { count, rows } = await UserRepository.findAndCountAll(request);

    logger.info('Users retrieved successfully', {
      count,
      limit: request.limit,
      offset: request.offset,
    });

    return {
      data: rows.map(userProfileDTO),
      pagination: createPagination(count, rows, request.limit, request.offset),
    };
  } catch (error) {
    logger.error('Failed to retrieve users', {
      message: error.message,
    });
    throw error;
  }
};

export const getUsersByRole = async (role) => {
  try {
    const users = await UserRepository.findUsersByRole(role);

    logger.info('Users retrieved by role', {
      role,
      count: users.length,
    });

    return {
      user_ids: users.map((user) => user.id),
    };
  } catch (error) {
    logger.error('Failed to retrieve users by role', {
      role,
      message: error.message,
    });
    throw error;
  }
};

export const getUserProfile = async (userId) => {
  try {
    const user = await UserRepository.findById(userId);

    if (!user) {
      logger.warn('User profile retrieval failed: user not found', { userId });
      throw new AppError(5, 'User not found');
    }

    logger.info('User profile retrieved successfully', { userId });

    return userProfileDTO(user);
  } catch (error) {
    logger.error('Failed to retrieve user profile', {
      userId,
      message: error.message,
    });
    throw error;
  }
};

export const createUserProfile = async ({ user_id: userId, date_of_birth, gender, address }) => {
  try {
    const result = await sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!user) {
        throw new AppError(5, 'User not found');
      }

      const existingProfile = await UserProfile.findOne({
        where: { user_id: userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (existingProfile) {
        throw new AppError(6, 'User profile already exists');
      }

      await UserRepository.createUserProfile(
        userId,
        {
          date_of_birth: date_of_birth || null,
          gender: gender || null,
          address: address || null,
        },
        transaction,
      );

      return userProfileDTO(await UserRepository.findById(userId, { transaction }));
    });

    logger.info('User profile created successfully', { userId });

    return result;
  } catch (error) {
    logger.error('Failed to create user profile', {
      userId,
      message: error.message,
    });
    throw error;
  }
};

export const updateUserProfile = async (request) => {
  const { user_id: userId } = request;

  try {
    const result = await sequelize.transaction(async (transaction) => {
      const {
        first_name,
        has_first_name,
        last_name,
        has_last_name,
        phone_number,
        has_phone_number,
        date_of_birth,
        has_date_of_birth,
        gender,
        has_gender,
        address,
        has_address,
      } = request;

      const accountData = {};
      if (has_first_name) accountData.first_name = first_name;
      if (has_last_name) accountData.last_name = last_name;
      if (has_phone_number) accountData.phone_number = phone_number || null;

      const profileData = {};
      if (has_date_of_birth) profileData.date_of_birth = date_of_birth || null;
      if (has_gender) profileData.gender = gender || null;
      if (has_address) profileData.address = address || null;

      const updatedUser = await UserRepository.updateUserProfile(
        userId,
        accountData,
        profileData,
        transaction,
      );

      if (!updatedUser) {
        throw new AppError(5, 'User not found');
      }

      return userProfileDTO(updatedUser);
    });

    logger.info('User profile updated successfully', { userId });

    return result;
  } catch (error) {
    logger.error('Failed to update user profile', {
      userId,
      message: error.message,
    });
    throw error;
  }
};

export const updateUserStatus = async (userId, status) => {
  try {
    const updatedUser = await UserRepository.update(userId, {
      account_status: status,
    });

    if (!updatedUser) {
      throw new AppError(5, 'User not found');
    }

    if (status === 'SUSPENDED') {
      await revokeUserRefreshTokens(userId);

      await sendNotification({
        user_id: userId,
        type: 'ACCOUNT_STATUS',
        title: 'Account Suspended',
        body: 'Your account has been suspended.',
        data: JSON.stringify({}),
      });

      logger.info('User account suspended and notification sent', { userId });
    } else {
      logger.info('User account status updated', {
        userId,
        status,
      });
    }

    return userProfileDTO(updatedUser);
  } catch (error) {
    logger.error('Failed to update user account status', {
      userId,
      status,
      message: error.message,
    });
    throw error;
  }
};

export const getUserInfoBatch = async (userIds) => {
  try {
    const users = await UserRepository.findUserInfoByIds(userIds);

    logger.info('Batch user information retrieved', {
      requestedCount: userIds.length,
      returnedCount: users.length,
    });

    return users.map((user) => {
      const userData = user.toJSON();

      return {
        user_id: userData.id,
        full_name: `${userData.first_name} ${userData.last_name}`.trim(),
        gender: userData.userProfile?.gender || '',
      };
    });
  } catch (error) {
    logger.error('Failed to retrieve batch user information', {
      message: error.message,
    });
    throw error;
  }
};

export const requestAccountDeletion = async (userId) => {
  try {
    const result = await sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(userId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!user) {
        throw new AppError(5, 'User not found');
      }

      const existingRequest = await UserDeletionRequest.findOne({
        where: { user_id: userId, status: 'PENDING' },
        transaction,
      });

      if (existingRequest) {
        throw new AppError(6, 'A deletion request is already pending');
      }

      const deletionRequest = await UserDeletionRequest.create(
        { user_id: userId },
        { transaction },
      );

      return {
        request_id: deletionRequest.id,
        status: deletionRequest.status,
        message: 'Account deletion request submitted for admin review',
      };
    });

    logger.info('Account deletion request submitted', {
      userId,
      requestId: result.request_id,
    });

    return result;
  } catch (error) {
    logger.error('Failed to submit account deletion request', {
      userId,
      message: error.message,
    });
    throw error;
  }
};

export const getAccountDeletionRequests = async ({ limit, offset, status }) => {
  try {
    const { count, rows } = await UserDeletionRequest.findAndCountAll({
      where: status ? { status } : undefined,
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['first_name', 'last_name', 'email'],
        },
      ],
      limit,
      offset,
      order: [['createdAt', 'DESC']],
    });

    logger.info('Account deletion requests retrieved', {
      count,
      status: status || 'ALL',
      limit,
      offset,
    });

    return {
      requests: rows.map((request) => {
        const data = request.toJSON();
        const { user, ...requestData } = data;

        return {
          id: requestData.id,
          user_id: requestData.user_id,
          user_name: `${user.first_name} ${user.last_name}`.trim(),
          email: user.email,
          status: requestData.status,
          rejection_reason: requestData.rejection_reason || '',
          created_at: requestData.createdAt?.toISOString() || '',
          reviewed_at: requestData.reviewed_at?.toISOString() || '',
          reviewed_by: requestData.reviewed_by || 0,
        };
      }),
      pagination: createPagination(count, rows, limit, offset),
    };
  } catch (error) {
    logger.error('Failed to retrieve account deletion requests', {
      message: error.message,
    });
    throw error;
  }
};

export const reviewAccountDeletion = async ({
  request_id: requestId,
  admin_id: adminId,
  decision,
  rejection_reason: rejectionReason,
  account_status: accountStatus,
}) => {
  try {
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new AppError(3, 'Decision must be APPROVED or REJECTED');
    }

    const deletionRequest = await UserDeletionRequest.findByPk(requestId);

    if (!deletionRequest) {
      throw new AppError(5, 'Account deletion request not found');
    }

    if (deletionRequest.status !== 'PENDING') {
      throw new AppError(6, 'Account deletion request has already been reviewed');
    }

    const userId = deletionRequest.user_id;

    await deletionRequest.update({
      status: decision,
      rejection_reason: decision === 'REJECTED' ? rejectionReason : null,
      reviewed_by: adminId,
      reviewed_at: new Date(),
    });

    if (decision === 'APPROVED') {
      await User.update(
        { account_status: accountStatus || 'INACTIVE' },
        { where: { id: deletionRequest.user_id } },
      );
    }

    try {
      await sendNotification({
        user_id: userId,
        type: 'ACCOUNT_STATUS',
        title: decision === 'APPROVED' ? 'Account Deletion Approved' : 'Account Deletion Rejected',
        body:
          decision === 'APPROVED'
            ? 'Your account deletion request has been approved. Your account will be deleted within 24 hours.'
            : `Your account deletion request has been rejected. ${rejectionReason || ''}`,
        data: JSON.stringify({
          status: decision,
        }),
      });

      logger.info('Account deletion decision notification sent', {
        requestId,
        userId,
        decision,
      });
    } catch (error) {
      logger.error('Failed to send account deletion decision notification', {
        requestId,
        userId,
        message: error.message,
      });
    }

    logger.info('Account deletion request reviewed', {
      requestId,
      adminId,
      userId,
      decision,
    });

    return {
      status: decision,
      message:
        decision === 'APPROVED'
          ? 'Account deletion request approved'
          : 'Account deletion request rejected',
    };
  } catch (error) {
    logger.error('Failed to review account deletion request', {
      requestId,
      adminId,
      decision,
      message: error.message,
    });
    throw error;
  }
};
