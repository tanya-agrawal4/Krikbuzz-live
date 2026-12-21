import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import express, { type Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAppWithContext, type AppRateLimitConfig } from '../src/app.js';
import { createRequireAuth, requireRole } from '../src/middleware/auth.js';
import { errorHandler, notFoundHandler } from '../src/middleware/errorHandler.js';
import type { CreateUserInput, StoredUser, UserStore } from '../src/services/userStore.js';
import { Prisma } from '@prisma/client';

const TEST_JWT_SECRET = 'test-only-jwt-secret-that-is-longer-than-32-chars';

interface TestHarness {
  app: Express;
  users: Map<string, StoredUser>;
  userStore: UserStore;
}

function createInMemoryUserStore(): { users: Map<string, StoredUser>; userStore: UserStore } {
  const users = new Map<string, StoredUser>();

  const userStore: UserStore = {
    async findByEmail(email) {
      for (const user of users.values()) {
        if (user.email === email) {
          return user;
        }
      }
      return null;
    },
    async findById(id) {
      return users.get(id) ?? null;
    },
    async create(input: CreateUserInput) {
      const existing = await userStore.findByEmail(input.email);
      if (existing) {
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        });
      }
      const now = new Date();
      const user: StoredUser = {
        id: crypto.randomUUID(),
        email: input.email,
        passwordHash: input.passwordHash,
        name: input.name,
        role: input.role,
        createdAt: now,
        updatedAt: now,
      };
      users.set(user.id, user);
      return user;
    },
  };

  return { users, userStore };
}

function createTestHarness(rateLimit?: AppRateLimitConfig): TestHarness {
  const { users, userStore } = createInMemoryUserStore();
  const { app: apiApp, authService } = createAppWithContext({
    logLevel: 'silent',
    jwtSecret: TEST_JWT_SECRET,
    jwtExpiresIn: '1h',
    bcryptRounds: 4,
    userStore,
    authRateLimit: rateLimit ?? { windowMs: 60_000, signupMax: 100, loginMax: 100 },
  });

  // Mount test-only protected routes using the real auth and role middlewares.
  const app = express();
  const requireAuth = createRequireAuth(authService);
  app.get('/test/protected', requireAuth, (req, res) => {
    res.status(200).json({ user: req.user });
  });
  app.get('/test/admin-only', requireAuth, requireRole('admin'), (req, res) => {
    res.status(200).json({ ok: true, user: req.user });
  });
  app.use(apiApp);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, users, userStore };
}

describe('Authentication API', () => {
  it('registers a new fan user, hashes password with bcrypt, and never exposes passwordHash', async () => {
    const { app, users } = createTestHarness();

    const response = await request(app).post('/api/auth/signup').send({
      email: '  Aarav@Example.COM ',
      password: 'Password123',
      name: '  Aarav Sharma  ',
    });

    expect(response.status).toBe(201);
    expect(typeof response.body.token).toBe('string');
    expect(response.body.user).toMatchObject({
      email: 'aarav@example.com',
      name: 'Aarav Sharma',
      role: 'fan',
    });
    expect(response.body.user).not.toHaveProperty('passwordHash');
    expect(response.body.user).not.toHaveProperty('password');

    const stored = users.get(response.body.user.id);
    expect(stored).toBeDefined();
    expect(stored?.role).toBe('FAN');
    expect(stored?.passwordHash).not.toBe('Password123');
    expect(await bcrypt.compare('Password123', stored!.passwordHash)).toBe(true);
  });

  it('rejects duplicate email registration (case-insensitive)', async () => {
    const { app } = createTestHarness();

    const first = await request(app).post('/api/auth/signup').send({
      email: 'dup@example.com',
      password: 'Password123',
      name: 'First User',
    });
    expect(first.status).toBe(201);

    const second = await request(app).post('/api/auth/signup').send({
      email: 'DUP@example.com',
      password: 'Password123',
      name: 'Second User',
    });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('EMAIL_EXISTS');
  });

  it('validates email, password, and name on signup', async () => {
    const { app } = createTestHarness();

    const response = await request(app).post('/api/auth/signup').send({
      email: 'not-an-email',
      password: 'short',
      name: 'A',
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.length).toBeGreaterThanOrEqual(3);
  });

  it('logs in successfully with correct credentials and returns token + safe user', async () => {
    const { app } = createTestHarness();

    await request(app).post('/api/auth/signup').send({
      email: 'priya@example.com',
      password: 'Password123',
      name: 'Priya Nair',
    });

    const loginResponse = await request(app).post('/api/auth/login').send({
      email: 'PRIYA@example.com',
      password: 'Password123',
    });

    expect(loginResponse.status).toBe(200);
    expect(typeof loginResponse.body.token).toBe('string');
    expect(loginResponse.body.user).toMatchObject({
      email: 'priya@example.com',
      name: 'Priya Nair',
      role: 'fan',
    });
    expect(loginResponse.body.user).not.toHaveProperty('passwordHash');
  });

  it('rejects incorrect password and unknown email with identical 401 response', async () => {
    const { app } = createTestHarness();

    await request(app).post('/api/auth/signup').send({
      email: 'rahul@example.com',
      password: 'Password123',
      name: 'Rahul Verma',
    });

    const wrongPassword = await request(app).post('/api/auth/login').send({
      email: 'rahul@example.com',
      password: 'WrongPassword1',
    });
    const unknownEmail = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'WrongPassword1',
    });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    });
    expect(unknownEmail.body).toEqual(wrongPassword.body);
  });

  it('rejects missing or non-bearer tokens on protected routes', async () => {
    const { app } = createTestHarness();

    const missing = await request(app).get('/test/protected');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('AUTH_REQUIRED');

    const basic = await request(app).get('/test/protected').set('Authorization', 'Basic abcdef');
    expect(basic.status).toBe(401);
    expect(basic.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects invalid, wrong-secret, and expired tokens', async () => {
    const { app } = createTestHarness();

    const malformed = await request(app)
      .get('/test/protected')
      .set('Authorization', 'Bearer not-a-jwt');
    expect(malformed.status).toBe(401);
    expect(malformed.body.error.code).toBe('INVALID_TOKEN');

    const wrongSecretToken = jwt.sign(
      { sub: 'u1', role: 'admin', email: 'admin@example.com' },
      'another-secret-that-is-also-at-least-32-characters',
      { algorithm: 'HS256', expiresIn: '1h' },
    );
    const wrongSecret = await request(app)
      .get('/test/protected')
      .set('Authorization', `Bearer ${wrongSecretToken}`);
    expect(wrongSecret.status).toBe(401);
    expect(wrongSecret.body.error.code).toBe('INVALID_TOKEN');

    const expiredToken = jwt.sign(
      { sub: 'u1', role: 'fan', email: 'fan@example.com' },
      TEST_JWT_SECRET,
      { algorithm: 'HS256', expiresIn: -10 },
    );
    const expired = await request(app)
      .get('/test/protected')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('INVALID_TOKEN');
  });

  it('enforces server-side roles and checks persisted user state', async () => {
    const { app, userStore, users } = createTestHarness();

    const fanSignup = await request(app).post('/api/auth/signup').send({
      email: 'fan@example.com',
      password: 'Password123',
      name: 'Fan User',
    });
    const fanToken = fanSignup.body.token as string;

    const fanProtected = await request(app)
      .get('/test/protected')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanProtected.status).toBe(200);
    expect(fanProtected.body.user.role).toBe('fan');

    const fanAdmin = await request(app)
      .get('/test/admin-only')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanAdmin.status).toBe(403);
    expect(fanAdmin.body.error.code).toBe('FORBIDDEN');

    const adminHash = await bcrypt.hash('AdminPass123', 4);
    const adminUser = await userStore.create({
      email: 'admin@example.com',
      passwordHash: adminHash,
      name: 'Admin User',
      role: 'ADMIN',
    });
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123',
    });
    const adminToken = adminLogin.body.token as string;

    const adminAllowed = await request(app)
      .get('/test/admin-only')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAllowed.status).toBe(200);
    expect(adminAllowed.body.ok).toBe(true);

    // Downgrading the role in the database must revoke admin access even with an existing token.
    users.set(adminUser.id, { ...adminUser, role: 'FAN' });
    const downgraded = await request(app)
      .get('/test/admin-only')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(downgraded.status).toBe(403);
    expect(downgraded.body.error.code).toBe('FORBIDDEN');
  });

  it('blocks privilege escalation when a client attempts to self-assign admin role on signup', async () => {
    const { app, users } = createTestHarness();

    const response = await request(app).post('/api/auth/signup').send({
      email: 'sneaky@example.com',
      password: 'Password123',
      name: 'Sneaky User',
      role: 'admin',
      isAdmin: true,
    });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('fan');

    const stored = users.get(response.body.user.id);
    expect(stored?.role).toBe('FAN');

    const decoded = jwt.decode(response.body.token as string) as { role?: string };
    expect(decoded.role).toBe('fan');

    const adminAttempt = await request(app)
      .get('/test/admin-only')
      .set('Authorization', `Bearer ${response.body.token}`);
    expect(adminAttempt.status).toBe(403);
    expect(adminAttempt.body.error.code).toBe('FORBIDDEN');
  });

  it('rate limits repeated auth requests', async () => {
    const { app } = createTestHarness({ windowMs: 60_000, signupMax: 5, loginMax: 2 });

    const r1 = await request(app).post('/api/auth/login').send({
      email: 'x@example.com',
      password: 'Password123',
    });
    const r2 = await request(app).post('/api/auth/login').send({
      email: 'x@example.com',
      password: 'Password123',
    });
    const r3 = await request(app).post('/api/auth/login').send({
      email: 'x@example.com',
      password: 'Password123',
    });

    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMITED');
  });
});
