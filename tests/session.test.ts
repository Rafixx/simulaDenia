import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleSession, hasSession } from '../netlify/lib/session.ts';

const credentials = { password: 'clave-de-prueba', token: 't' };
const login = (
  body: unknown,
  origin = 'https://x.test',
  config = credentials,
) =>
  handleSession(
    new Request('https://x.test/api/session', {
      method: 'POST',
      headers: { origin },
      body: JSON.stringify(body),
    }),
    config,
  );
const withCookie = (cookie: string) =>
  new Request('https://x.test/api/courses', { headers: { cookie } });

test('la contraseña correcta abre una sesión válida', async () => {
  const response = await login({
    user: ' Gestor ',
    password: credentials.password,
  });
  assert.equal(response.status, 200);
  const header = response.headers.get('set-cookie') ?? '';
  assert.match(header, /HttpOnly; Secure; SameSite=Strict/);
  const cookie = header.split(';')[0];
  assert.equal(hasSession(withCookie(`a=1; ${cookie}`), credentials), true);
  // Cambiar la contraseña cierra las sesiones abiertas
  assert.equal(
    hasSession(withCookie(cookie), { ...credentials, password: 'otra' }),
    false,
  );
  // Ampliar la caducidad rompe la firma
  const forged = cookie.replace(/=\d+/, '=9999999999');
  assert.equal(hasSession(withCookie(forged), credentials), false);
});

test('la sesión caduca', async (t) => {
  const response = await login({
    user: 'gestor',
    password: credentials.password,
  });
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0];
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 13 * 3600 * 1000 });
  assert.equal(hasSession(withCookie(cookie), credentials), false);
});

test('rechaza credenciales, origen y configuración incorrectos', async () => {
  const good = { user: 'gestor', password: credentials.password };
  assert.equal((await login({ ...good, password: 'no' })).status, 401);
  assert.equal((await login({ ...good, user: 'otro' })).status, 401);
  assert.equal((await login(null)).status, 401);
  assert.equal((await login(good, 'https://malo.test')).status, 403);
  const empty = { password: '', token: 't' };
  assert.equal(
    (await login({ user: 'gestor', password: '' }, undefined, empty)).status,
    500,
  );
  assert.equal(
    hasSession(withCookie('gestor_session=9999999999.ab'), empty),
    false,
  );
});
