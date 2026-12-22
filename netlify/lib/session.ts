/**
 * Acceso con una cuenta compartida: una cookie firmada, sin base de datos.
 * La firma combina la contraseña y el token de GitHub: cambiar cualquiera de
 * los dos cierra todas las sesiones abiertas.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const USERNAME = 'gestor';
const COOKIE = 'gestor_session';
const DURATION = 12 * 60 * 60; // segundos

export type Credentials = {
  password: string | undefined;
  token: string | undefined;
};

const now = () => Math.floor(Date.now() / 1000);
const digest = (text: string) => createHash('sha256').update(text).digest();
const equal = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

const sign = (expires: string, { password, token }: Credentials) =>
  createHmac('sha256', `${token}\n${password}`).update(expires).digest('hex');

const cookie = (value: string, maxAge: number) =>
  `${COOKIE}=${value}; Path=/api; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;

export function isSameOrigin(req: Request): boolean {
  return req.headers.get('origin') === new URL(req.url).origin;
}

export function hasSession(req: Request, credentials: Credentials): boolean {
  if (!credentials.password || !credentials.token) return false;
  const match = /(?:^|;\s*)gestor_session=(\d+)\.([0-9a-f]+)/.exec(
    req.headers.get('cookie') ?? '',
  );
  if (!match) return false;
  return (
    equal(match[2], sign(match[1], credentials)) && Number(match[1]) > now()
  );
}

export async function handleSession(
  req: Request,
  credentials: Credentials,
): Promise<Response> {
  const reply = (status: number, error?: string, setCookie?: string) =>
    Response.json(error ? { error } : {}, {
      status,
      headers: {
        'Cache-Control': 'no-store',
        ...(setCookie && { 'Set-Cookie': setCookie }),
      },
    });

  if (!isSameOrigin(req)) return reply(403, 'Origen no permitido.');
  if (req.method === 'DELETE') return reply(200, undefined, cookie('', 0));
  if (req.method !== 'POST') return reply(405, 'Método no permitido.');
  if (!credentials.password || !credentials.token)
    return reply(500, 'Falta configurar el acceso en Netlify.');

  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const user = String(body?.user ?? '')
    .trim()
    .toLowerCase();
  const validPassword = equal(
    String(body?.password ?? ''),
    credentials.password,
  );
  if (user !== USERNAME || !validPassword)
    return reply(401, 'Usuario o contraseña incorrectos.');

  const expires = String(now() + DURATION);
  return reply(
    200,
    undefined,
    cookie(`${expires}.${sign(expires, credentials)}`, DURATION),
  );
}
