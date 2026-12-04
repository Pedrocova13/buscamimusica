// API de cuentas (Cloudflare Pages Functions + D1).
// POST /api/register, POST /api/login, POST /api/logout, GET /api/me, PUT /api/spotify

import { hashPassword, checkPassword, randomToken, sha256, seal, open } from '../../lib/crypto.js';

const DAY = 86_400_000;
const SESSION_DAYS = 90;
const MAX_FAILS = 10;
const LOCK_MS = 15 * 60_000;
const NAME_RE = /^[a-z0-9._-]{3,30}$/;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const fail = (status, error) => json({ error }, status);

const cookie = (token, maxAge) =>
  `sid=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const readSid = (req) => /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.get('Cookie') || '')?.[1];

async function currentUser(env, req) {
  const sid = readSid(req);
  if (!sid) return null;
  return env.DB.prepare(
    'SELECT u.id, u.name, u.spotify FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?',
  ).bind(await sha256(sid), Date.now()).first();
}

async function startSession(env, userId) {
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions (hash, user_id, expires) VALUES (?, ?, ?)')
    .bind(await sha256(token), userId, Date.now() + SESSION_DAYS * DAY).run();
  return cookie(token, SESSION_DAYS * 86_400);
}

async function credentials(req) {
  const body = await req.json().catch(() => null);
  const name = String(body?.user ?? '').trim().toLowerCase();
  const pass = String(body?.pass ?? '');
  if (!NAME_RE.test(name)) return { error: 'El usuario debe tener de 3 a 30 caracteres: letras, números, punto, guion o guion bajo.' };
  if (pass.length < 8 || pass.length > 200) return { error: 'La contraseña debe tener al menos 8 caracteres.' };
  return { name, pass };
}

const spotifyOf = async (env, user) => (user.spotify ? open(user.spotify, env.ENC_KEY).catch(() => null) : null);

const routes = {
  async 'POST register'({ env, request }) {
    const c = await credentials(request);
    if (c.error) return fail(400, c.error);
    const exists = await env.DB.prepare('SELECT 1 FROM users WHERE name = ?').bind(c.name).first();
    if (exists) return fail(409, 'Ese usuario ya existe. Elige otro o entra con tu contraseña.');
    const { meta } = await env.DB.prepare('INSERT INTO users (name, pass, created) VALUES (?, ?, ?)')
      .bind(c.name, await hashPassword(c.pass), Date.now()).run();
    return json({ user: c.name, spotify: null }, 201, { 'Set-Cookie': await startSession(env, meta.last_row_id) });
  },

  async 'POST login'({ env, request }) {
    const c = await credentials(request);
    if (c.error) return fail(400, 'Usuario o contraseña incorrectos.');
    const u = await env.DB.prepare('SELECT * FROM users WHERE name = ?').bind(c.name).first();
    if (!u) return fail(401, 'Usuario o contraseña incorrectos.');
    if (u.locked_until > Date.now()) return fail(429, 'Demasiados intentos. Espera 15 minutos.');
    if (!(await checkPassword(c.pass, u.pass))) {
      const fails = u.fails + 1;
      await env.DB.prepare('UPDATE users SET fails = ?, locked_until = ? WHERE id = ?')
        .bind(fails >= MAX_FAILS ? 0 : fails, fails >= MAX_FAILS ? Date.now() + LOCK_MS : 0, u.id).run();
      return fail(401, 'Usuario o contraseña incorrectos.');
    }
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET fails = 0, locked_until = 0 WHERE id = ?').bind(u.id),
      env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()),
    ]);
    return json({ user: u.name, spotify: await spotifyOf(env, u) }, 200, { 'Set-Cookie': await startSession(env, u.id) });
  },

  async 'POST logout'({ env, request }) {
    const sid = readSid(request);
    if (sid) await env.DB.prepare('DELETE FROM sessions WHERE hash = ?').bind(await sha256(sid)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  },

  async 'GET me'({ env, request }) {
    const u = await currentUser(env, request);
    if (!u) return json({ user: null, spotify: null });
    return json({ user: u.name, spotify: await spotifyOf(env, u) });
  },

  async 'PUT spotify'({ env, request }) {
    const u = await currentUser(env, request);
    if (!u) return fail(401, 'No has entrado.');
    const body = await request.json().catch(() => null);
    const clientId = String(body?.clientId ?? '');
    const refresh = String(body?.refresh ?? '');
    if (!/^[A-Za-z0-9]{20,64}$/.test(clientId) || !refresh || refresh.length > 1000) return fail(400, 'Datos de Spotify no válidos.');
    await env.DB.prepare('UPDATE users SET spotify = ? WHERE id = ?').bind(await seal({ clientId, refresh }, env.ENC_KEY), u.id).run();
    return json({ ok: true });
  },
};

export async function onRequest(ctx) {
  const { request, params } = ctx;
  const handler = routes[`${request.method} ${(params.path || []).join('/')}`];
  if (!handler) return fail(404, 'No existe.');
  // Contra CSRF: un formulario de otra web no puede enviar JSON sin permiso del navegador.
  if (request.method !== 'GET' && !(request.headers.get('Content-Type') || '').startsWith('application/json')) {
    return fail(415, 'Envía JSON.');
  }
  try {
    return await handler(ctx);
  } catch (e) {
    console.error(e);
    return fail(500, 'Error del servidor. Inténtalo de nuevo.');
  }
}
