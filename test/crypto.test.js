import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, checkPassword, seal, open, randomToken } from '../lib/crypto.js';

test('la contraseña correcta pasa y la incorrecta no', async () => {
  const stored = await hashPassword('una clave larga');
  assert.equal(await checkPassword('una clave larga', stored), true);
  assert.equal(await checkPassword('otra clave', stored), false);
  assert.notEqual(stored, await hashPassword('una clave larga'), 'cada hash lleva su sal');
});

test('el acceso a Spotify se cifra y se descifra', async () => {
  const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const data = { clientId: 'abc123abc123abc123abc123', refresh: 'AQ-xyz' };
  const sealed = await seal(data, key);
  assert.ok(!sealed.includes('AQ-xyz'));
  assert.deepEqual(await open(sealed, key), data);
  const other = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  await assert.rejects(open(sealed, other));
});

test('los tokens de sesión son únicos y seguros para cookies', () => {
  const a = randomToken();
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, randomToken());
});
