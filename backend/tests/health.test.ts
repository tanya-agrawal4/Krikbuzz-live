import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';

const app = createApp({ logLevel: 'silent' });

describe('GET /api/health', () => {
  it('returns exactly {"status":"ok"} with status 200', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.text).toBe('{"status":"ok"}');
    expect(response.body).toEqual({ status: 'ok' });
  });
});

describe('Error handling', () => {
  it('returns 404 JSON for unknown routes', async () => {
    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /api/does-not-exist',
      },
    });
  });

  it('returns 400 JSON for malformed JSON payloads', async () => {
    const response = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"invalid":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON in request body',
      },
    });
  });
});

describe('parseEnv', () => {
  it('parses valid test env without requiring DATABASE_URL', () => {
    const env = parseEnv({ NODE_ENV: 'test', PORT: '4500' });

    expect(env.NODE_ENV).toBe('test');
    expect(env.PORT).toBe(4500);
    expect(env.AI_PROVIDER).toBe('gemini');
  });

  it('rejects missing DATABASE_URL outside test environment', () => {
    expect(() => parseEnv({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/);
  });

  it('rejects invalid DATABASE_URL protocol', () => {
    expect(() =>
      parseEnv({ NODE_ENV: 'development', DATABASE_URL: 'mysql://localhost/krikbuzz' }),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects missing JWT_SECRET outside test environment', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/krikbuzz_live',
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it('rejects short JWT_SECRET', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'test',
        JWT_SECRET: 'too-short',
      }),
    ).toThrow(/JWT_SECRET/);
  });
});
