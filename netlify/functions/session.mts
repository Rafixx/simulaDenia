import { handleSession } from '../lib/session.ts';

export default (req: Request): Promise<Response> =>
  handleSession(req, {
    password: process.env.COURSES_ADMIN_PASSWORD,
    token: process.env.COURSES_GITHUB_TOKEN,
  });

export const config = {
  path: '/api/session',
  // Freno a quien pruebe contraseñas: 10 intentos por IP cada 3 minutos
  rateLimit: {
    windowLimit: 10,
    windowSize: 180,
    aggregateBy: ['ip', 'domain'],
  },
};
