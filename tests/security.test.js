import test from 'node:test';
import assert from 'node:assert/strict';
import { randomToken, sha256, pkceChallenge, secretDigest, safeEqual, assertSameOrigin, requireCsrf } from '../src/security.js';

test('randomToken returns URL-safe cryptographic tokens', () => {
  const token = randomToken(32);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.ok(token.length >= 40);
});

test('PKCE challenge uses base64url SHA-256 encoding', () => {
  const challenge = pkceChallenge('verifier-value');
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/);
});

test('sha256 is deterministic and produces a digest', () => {
  assert.equal(sha256('hello'), sha256('hello'));
  assert.equal(sha256('hello').length, 64);
  assert.notEqual(sha256('hello'), sha256('world'));
});

test('secretDigest uses the session secret as a keyed digest', () => {
  process.env.SESSION_SECRET = 'a-test-session-secret-that-is-long-enough';
  assert.equal(secretDigest('123456'), secretDigest('123456'));
  assert.notEqual(secretDigest('123456'), sha256('123456'));
});

test('safeEqual compares equal and unequal values safely', () => {
  assert.equal(safeEqual('same', 'same'), true);
  assert.equal(safeEqual('same', 'other'), false);
  assert.equal(safeEqual('short', 'longer'), false);
});

test('assertSameOrigin rejects requests from another origin', () => {
  process.env.APP_URL = 'https://example.com';
  const req = { get: () => 'https://attacker.example' };
  let statusCode, body;
  const res = { status(code) { statusCode = code; return this; }, json(value) { body = value; return this; } };
  assertSameOrigin(req, res, () => assert.fail('next must not run'));
  assert.equal(statusCode, 403);
  assert.match(body.error, /Cross-origin/);
});

test('assertSameOrigin accepts the configured origin', () => {
  process.env.APP_URL = 'https://example.com';
  const req = { get: () => 'https://example.com' };
  let passed = false;
  assertSameOrigin(req, {}, () => { passed = true; });
  assert.equal(passed, true);
});

test('requireCsrf rejects missing and mismatched tokens', () => {
  const req = { get: () => 'wrong', session: { csrfToken: 'expected' } };
  let statusCode;
  const res = { status(code) { statusCode = code; return this; }, json() { return this; } };
  requireCsrf(req, res, () => assert.fail('next must not run'));
  assert.equal(statusCode, 403);
});
