import assert from 'node:assert/strict';
import test from 'node:test';
import { getStaffLoginErrorMessage, validateStaffLogin } from './staff-login.js';

test('validates missing staff login credentials with field-specific messages', () => {
  assert.deepEqual(validateStaffLogin('', 'password'), {
    email: 'Please enter your email.',
  });
  assert.deepEqual(validateStaffLogin('staff@example.com', ''), {
    password: 'Please enter your password.',
  });
  assert.deepEqual(validateStaffLogin('', ''), {
    email: 'Please enter your email.',
    password: 'Please enter your password.',
  });
  assert.deepEqual(validateStaffLogin('staff@example.com', 'password'), {});
});

test('maps staff login failures without exposing which credential was incorrect', () => {
  assert.equal(
    getStaffLoginErrorMessage(Object.assign(new Error('Unauthorized'), { status: 401 })),
    'Invalid email or password.',
  );
  assert.equal(
    getStaffLoginErrorMessage(new TypeError('Failed to fetch')),
    'Unable to connect to the server. Check your connection and try again.',
  );
  assert.equal(
    getStaffLoginErrorMessage(Object.assign(new Error('Too many authentication requests.'), { status: 429 })),
    'Too many authentication requests.',
  );
  assert.equal(
    getStaffLoginErrorMessage(Object.assign(new Error('Login failed. Please try again later.'), { status: 500 })),
    'Login failed. Please try again later.',
  );
  assert.equal(
    getStaffLoginErrorMessage(new SyntaxError('Unexpected token')),
    'The server returned an invalid response. Please try again.',
  );
});
