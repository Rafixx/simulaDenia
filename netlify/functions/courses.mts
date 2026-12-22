import { handleCourses } from '../lib/coursesApi.ts';
import { hasSession, isSameOrigin } from '../lib/session.ts';

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'GET' && !isSameOrigin(req))
    return Response.json({ error: 'Origen no permitido.' }, { status: 403 });

  const token = process.env.COURSES_GITHUB_TOKEN;
  const password = process.env.COURSES_ADMIN_PASSWORD;
  return handleCourses(req, {
    authorized: hasSession(req, { password, token }),
    token,
    repo: process.env.COURSES_GITHUB_REPO ?? 'Rafixx/simulaDenia',
    branch: process.env.COURSES_GITHUB_BRANCH ?? 'master',
    fetch,
  });
};

export const config = { path: '/api/courses' };
