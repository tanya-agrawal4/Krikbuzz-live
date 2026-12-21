import bcrypt from 'bcrypt';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { AppError } from '../middleware/errorHandler.js';
import { isUniqueConstraintError, type StoredUser, type UserStore } from './userStore.js';

export type PublicUserRole = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: PublicUserRole;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: PublicUser;
}

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters')
    .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 bytes')
    .refine(
      (value) => /[A-Za-z]/.test(value) && /\d/.test(value),
      'Password must include at least one letter and one number',
    ),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(80, 'Name must be at most 80 characters'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required').max(254),
  password: z
    .string()
    .min(1, 'Password is required')
    .max(72, 'Password must be at most 72 characters'),
});

const tokenPayloadSchema = z.object({
  sub: z.string().min(1),
  role: z.enum(['fan', 'admin']),
  email: z.string().email(),
});

// Precomputed dummy bcrypt hash (cost 10) for constant-time comparison when an email does not exist.
const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8l1Q6d7j4w6f8mY3v2zL8b6gH4nF9q';

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role === 'ADMIN' ? 'admin' : 'fan',
    createdAt: user.createdAt.toISOString(),
  };
}

export interface AuthServiceOptions {
  userStore: UserStore;
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
}

export interface AuthService {
  signup(rawInput: unknown): Promise<AuthResponse>;
  login(rawInput: unknown): Promise<AuthResponse>;
  verifyAndGetUser(token: string): Promise<PublicUser>;
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  const { userStore, jwtSecret, jwtExpiresIn, bcryptRounds } = options;

  function signAccessToken(user: PublicUser): string {
    if (!jwtSecret || jwtSecret.length < 32) {
      throw new AppError(500, 'Authentication is not properly configured', 'AUTH_CONFIG_ERROR');
    }

    const signOptions: SignOptions = {
      algorithm: 'HS256',
      expiresIn: jwtExpiresIn as SignOptions['expiresIn'],
    };

    return jwt.sign({ sub: user.id, role: user.role, email: user.email }, jwtSecret, signOptions);
  }

  return {
    async signup(rawInput: unknown): Promise<AuthResponse> {
      const parsed = signupSchema.parse(rawInput);

      const existing = await userStore.findByEmail(parsed.email);
      if (existing) {
        throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
      }

      const passwordHash = await bcrypt.hash(parsed.password, bcryptRounds);

      let created: StoredUser;
      try {
        // Always assign FAN on signup regardless of any extra fields sent by the client.
        created = await userStore.create({
          email: parsed.email,
          passwordHash,
          name: parsed.name,
          role: 'FAN',
        });
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw new AppError(409, 'An account with this email already exists', 'EMAIL_EXISTS');
        }
        throw err;
      }

      const user = toPublicUser(created);
      const token = signAccessToken(user);
      return { token, user };
    },

    async login(rawInput: unknown): Promise<AuthResponse> {
      const parsed = loginSchema.parse(rawInput);
      const existing = await userStore.findByEmail(parsed.email);

      const hashToCheck = existing?.passwordHash ?? DUMMY_PASSWORD_HASH;
      const passwordMatches = await bcrypt.compare(parsed.password, hashToCheck);

      if (!existing || !passwordMatches) {
        throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
      }

      const user = toPublicUser(existing);
      const token = signAccessToken(user);
      return { token, user };
    },

    async verifyAndGetUser(token: string): Promise<PublicUser> {
      if (!jwtSecret || jwtSecret.length < 32) {
        throw new AppError(500, 'Authentication is not properly configured', 'AUTH_CONFIG_ERROR');
      }

      let decoded: unknown;
      try {
        decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
      } catch {
        throw new AppError(401, 'Invalid or expired authentication token', 'INVALID_TOKEN');
      }

      const payload = tokenPayloadSchema.safeParse(decoded);
      if (!payload.success) {
        throw new AppError(401, 'Invalid authentication token payload', 'INVALID_TOKEN');
      }

      // Re-read the user from storage so role changes and account removals take effect immediately.
      const user = await userStore.findById(payload.data.sub);
      if (!user) {
        throw new AppError(401, 'Invalid authentication token', 'INVALID_TOKEN');
      }

      return toPublicUser(user);
    },
  };
}
