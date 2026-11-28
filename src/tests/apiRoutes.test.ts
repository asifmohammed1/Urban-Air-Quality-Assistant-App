import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createBaseExpressApp } from '../server/appFactory.ts';

describe('API HTTP routes & security headers', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createBaseExpressApp({ routerOptions: { maxRequestsPerWindow: 30 } });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('sets security headers, strips x-powered-by, and serves health & config routes', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; timestamp: string };
    expect(health.status).toBe('ok');
    expect(Number.isNaN(Date.parse(health.timestamp))).toBe(false);

    const res = await fetch(`${baseUrl}/api/config/maps`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-powered-by')).toBeNull();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('permissions-policy')).toBe('geolocation=(self)');
    expect(res.headers.get('x-permitted-cross-domain-policies')).toBe('none');
    expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(res.headers.get('x-frame-options')).toBeNull();
    const data = (await res.json()) as { apiKey: string };
    expect(typeof data.apiKey).toBe('string');
  });

  it('returns clean JSON 400 for malformed JSON bodies and JSON 404 for unknown API paths', async () => {
    const badJsonRes = await fetch(`${baseUrl}/api/environment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    expect(badJsonRes.status).toBe(400);
    const badJsonBody = (await badJsonRes.json()) as { error: string };
    expect(badJsonBody.error).toContain('Invalid JSON');

    const missingRes = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(missingRes.status).toBe(404);
    const missingBody = (await missingRes.json()) as { error: string };
    expect(missingBody.error).toContain('not found');
  });

  it('rejects invalid payloads with 400 across validated POST routes', async () => {
    const envRes = await fetch(`${baseUrl}/api/environment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: 999, lng: 0 }),
    });
    expect(envRes.status).toBe(400);

    const geoRes = await fetch(`${baseUrl}/api/geocode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: 'a' }),
    });
    expect(geoRes.status).toBe(400);

    const planRes = await fetch(`${baseUrl}/api/advisor/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ locationName: '' }),
    });
    expect(planRes.status).toBe(400);

    const askRes = await fetch(`${baseUrl}/api/advisor/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'x' }),
    });
    expect(askRes.status).toBe(400);

    const ttsRes = await fetch(`${baseUrl}/api/advisor/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'short' }),
    });
    expect(ttsRes.status).toBe(400);
  });

  it('enforces bounded sliding-window rate limiting with 429', async () => {
    const tightApp = createBaseExpressApp({ routerOptions: { maxRequestsPerWindow: 2 } });
    const tightServer = await new Promise<Server>((resolve) => {
      const s = tightApp.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = tightServer.address() as AddressInfo;
      const url = `http://127.0.0.1:${addr.port}/api/config/maps`;
      expect((await fetch(url)).status).toBe(200);
      expect((await fetch(url)).status).toBe(200);
      expect((await fetch(url)).status).toBe(429);
    } finally {
      await new Promise<void>((resolve) => tightServer.close(() => resolve()));
    }
  });
});
