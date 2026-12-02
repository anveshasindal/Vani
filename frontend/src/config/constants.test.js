import test from 'node:test';
import assert from 'node:assert/strict';
import { SOCKET_URL } from './constants.js';

test('SOCKET_URL falls back to http://localhost:5000 outside Vite env', () => {
  assert.equal(SOCKET_URL, 'http://localhost:5000');
});
