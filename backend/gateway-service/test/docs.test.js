import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.JWT_SECRET = 'test-secret';

const { default: app } = await import('../src/app.js');

test('GET /api/v1/openapi.json devuelve el documento OpenAPI sin token', async () => {
  const res = await request(app).get('/api/v1/openapi.json');
  assert.equal(res.status, 200);
  assert.match(res.body.openapi, /^3\./);
  assert.ok(res.body.paths['/api/v1/concerts']);
});

test('GET /api/v1/docs/ sirve Swagger UI sin token', async () => {
  const res = await request(app).get('/api/v1/docs/');
  assert.equal(res.status, 200);
  assert.match(res.text, /swagger-ui/i);
});
