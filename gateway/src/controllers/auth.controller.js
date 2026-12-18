import {
  registerAccount,
  loginUser,
  refreshAccessToken as refreshAccessTokenService,
  logoutUser as logoutUserService,
} from '../services/auth.service.js';
import { sucessResponse } from '../utils/apiResponse.js';
import { AppError } from '../utils/AppError.js';
import { forwardError } from '../utils/forwardError.js';

export const register = async (req, res, next) => {
  try {
    const response = await registerAccount(req.body);
    return sucessResponse(res, response.status, response.message);
  } catch (error) {
    return forwardError(error, next);
  }
};

export const login = async (req, res, next) => {
  try {
    const refresh_Token = req.cookies?.refreshToken;
    if (refresh_Token) {
      throw new AppError(401, 'Already logged in: refresh token found');
    }
    const { email, password } = req.body;

    const response = await loginUser(email, password);
    const { refreshToken, ...responseData } = response;
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    return sucessResponse(res, 200, 'User logged in successfully', responseData);
  } catch (error) {
    return forwardError(error, next);
  }
};

export const refreshToken = async (req, res, next) => {
  try {
    const currentRefreshToken = req.headers.cookie
      ?.split(';')
      .map((cookie) => cookie.trim())
      .find((cookie) => cookie.startsWith('refreshToken='))
      ?.slice('refreshToken='.length);
    if (!currentRefreshToken) {
      throw new AppError(401, 'Refresh token missing');
    }

    const tokens = await refreshAccessTokenService(currentRefreshToken);
    return sucessResponse(res, 200, 'Access token refreshed successfully', {
      accessToken: tokens.accessToken,
    });
  } catch (error) {
    return forwardError(error, next, (grpcError) => {
      if (grpcError.details === 'Session expired') {
        res.clearCookie('refreshToken', {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/api/v1/auth',
        });
      }
    });
  }
};

export const logout = async (req, res, next) => {
  try {
    const response = await logoutUserService(req.user.userId);

    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
    return sucessResponse(res, response.status, response.message);
  } catch (error) {
    return forwardError(error, next);
  }
};
