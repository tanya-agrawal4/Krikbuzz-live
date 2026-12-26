import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

  it('defaults HOST to 0.0.0.0 and allows empty CORS_ORIGIN in single-service production', () => {
    const env = parseEnv({
      NODE_ENV: 'production',
      PORT: '10000',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/krikbuzz?sslmode=require',
      JWT_SECRET: 'a-very-strong-production-secret-at-least-32-chars',
    });

    expect(env.HOST).toBe('0.0.0.0');
    expect(env.PORT).toBe(10000);
    expect(env.CORS_ORIGIN).toBe('');
  });
});

describe('Single-service static frontend serving', () => {
  it('serves index.html for SPA routes while keeping /api/* 404 JSON', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'krikbuzz-spa-test-'));
    try {
      fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><title>Krikbuzz</title>');
      const spaApp = createApp({
        nodeEnv: 'production',
        staticDir: tmpDir,
        logLevel: 'silent',
      });

      const home = await request(spaApp).get('/');
      expect(home.status).toBe(200);
      expect(home.headers['content-type']).toMatch(/text\/html/);
      expect(home.headers['cache-control']).toBe('no-cache');
      expect(home.text).toContain('Krikbuzz');

      const clientRoute = await request(spaApp).get('/scorecard');
      expect(clientRoute.status).toBe(200);
      expect(clientRoute.text).toContain('Krikbuzz');

      const missingApi = await request(spaApp).get('/api/missing-endpoint');
      expect(missingApi.status).toBe(404);
      expect(missingApi.headers['content-type']).toMatch(/application\/json/);
      expect(missingApi.body.error.code).toBe('NOT_FOUND');

      const health = await request(spaApp).get('/api/health');
      expect(health.status).toBe(200);
      expect(health.text).toBe('{"status":"ok"}');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
