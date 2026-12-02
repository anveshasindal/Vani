import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedCorsOrigin } from './env.js';

test('isAllowedCorsOrigin allows local origins, configured origins, and HTTPS Vercel URLs', () => {
  assert.equal(isAllowedCorsOrigin(undefined), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:5173'), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:4173'), true);
  assert.equal(isAllowedCorsOrigin('https://vani.vercel.app'), true);
  assert.equal(isAllowedCorsOrigin('https://vani-git-main-user.vercel.app/'), true);
  assert.equal(
    isAllowedCorsOrigin('https://custom.vani.org', ['https://custom.vani.org']),
    true
  );

  assert.equal(isAllowedCorsOrigin('https://evil.example.com', ['http://localhost:5173']), false);
  assert.equal(isAllowedCorsOrigin('http://insecure.vercel.app', ['http://localhost:5173']), false);
});
