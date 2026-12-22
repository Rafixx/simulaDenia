/**
 * API del panel: lee y publica `courses.json` en GitHub.
 * La autenticación llega resuelta para poder probar este módulo sin Netlify.
 */
import {
  describeChanges,
  isEditableSections,
  normalize,
  serialize,
  toEditable,
  validate,
} from '../../src/lib/coursesModel.ts';
import type { CoursesFile } from '../../src/lib/coursesModel.ts';

const FILE_PATH = 'src/data/courses.json';
const MAX_BODY = 500_000;

export type ApiDeps = {
  authorized: boolean;
  token: string | undefined;
  repo: string;
  branch: string;
  fetch: typeof fetch;
};

class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function github(deps: ApiDeps, init?: RequestInit): Promise<Response> {
  const ref = init ? '' : `?ref=${encodeURIComponent(deps.branch)}`;
  const response = await deps.fetch(
    `https://api.github.com/repos/${deps.repo}/contents/${FILE_PATH}${ref}`,
    {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${deps.token}`,
        'User-Agent': 'courses-admin',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    },
  );
  if (response.ok) return response;
  if (response.status === 409)
    throw new ApiError(
      409,
      'Los cursos han cambiado mientras editabas. Recarga la página para partir de la última versión.',
    );
  console.error('GitHub', response.status, await response.text());
  throw new ApiError(
    502,
    [401, 403, 404].includes(response.status)
      ? 'El permiso para publicar no funciona o ha caducado. Avisa a la persona que mantiene la web.'
      : 'No se ha podido conectar con GitHub. Inténtalo de nuevo en unos minutos.',
  );
}

async function readCurrent(deps: ApiDeps) {
  const response = await github(deps);
  const file = (await response.json()) as { sha: string; content: string };
  const text = Buffer.from(file.content, 'base64').toString('utf8');
  return {
    sha: file.sha,
    sections: toEditable(JSON.parse(text) as CoursesFile),
  };
}

async function publish(req: Request, deps: ApiDeps): Promise<Response> {
  const raw = await req.text();
  if (raw.length > MAX_BODY)
    throw new ApiError(413, 'Hay demasiados datos para publicar.');
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'Datos no válidos.');
  }
  const { sha, sections } = (body ?? {}) as Record<string, unknown>;
  if (typeof sha !== 'string' || !isEditableSections(sections))
    throw new ApiError(400, 'Datos no válidos.');

  const errors = validate(sections);
  if (errors.length)
    return json({ error: 'Hay campos por corregir.', errors }, 422);

  const current = await readCurrent(deps);
  if (current.sha !== sha)
    throw new ApiError(
      409,
      'Los cursos han cambiado mientras editabas. Recarga la página para partir de la última versión.',
    );
  const keys = (list: { key: string }[]) =>
    JSON.stringify(list.map((section) => section.key));
  if (keys(current.sections) !== keys(sections))
    throw new ApiError(400, 'No se pueden añadir ni quitar secciones.');

  const next = normalize(sections);
  const changes = describeChanges(current.sections, next);
  if (!changes.length) return json({ sha, sections: next, published: false });

  const response = await github(deps, {
    method: 'PUT',
    body: JSON.stringify({
      message: `content: Actualizar cursos desde el panel\n\n${changes.join('\n')}`,
      content: Buffer.from(serialize(next), 'utf8').toString('base64'),
      sha,
      branch: deps.branch,
    }),
  });
  const result = (await response.json()) as { content: { sha: string } };
  return json({ sha: result.content.sha, sections: next, published: true });
}

export async function handleCourses(
  req: Request,
  deps: ApiDeps,
): Promise<Response> {
  try {
    if (!deps.authorized) throw new ApiError(401, 'Tienes que iniciar sesión.');
    if (!deps.token)
      throw new ApiError(500, 'Falta configurar el permiso de publicación.');

    if (req.method === 'GET') return json(await readCurrent(deps));
    if (req.method === 'PUT') return await publish(req, deps);
    throw new ApiError(405, 'Método no permitido.');
  } catch (error) {
    if (error instanceof ApiError)
      return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'Ha ocurrido un error inesperado.' }, 500);
  }
}
