import type { RequestHandler } from 'express';
import type { AuthService, PublicUserRole } from '../services/authService.js';
import { AppError } from './errorHandler.js';

function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) {
    return null;
  }

  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer' || !parts[1]) {
    return null;
  }

  return parts[1];
}

export function createRequireAuth(authService: AuthService): RequestHandler {
  return async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      next(new AppError(401, 'Authentication token is required', 'AUTH_REQUIRED'));
      return;
    }

    try {
      req.user = await authService.verifyAndGetUser(token);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...allowedRoles: PublicUserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, 'Authentication token is required', 'AUTH_REQUIRED'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, 'You do not have permission to access this resource', 'FORBIDDEN'));
      return;
    }

    next();
  };
}
