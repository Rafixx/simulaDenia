import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleCourses } from '../netlify/lib/coursesApi.ts';
import type { ApiDeps } from '../netlify/lib/coursesApi.ts';
import type { EditableSection } from '../src/lib/coursesModel.ts';
import { fixture } from './fixture.ts';

const content = Buffer.from(JSON.stringify(fixture)).toString('base64');

function setup(overrides: Partial<ApiDeps> = {}, putStatus = 200) {
  const puts: { message: string; content: string; branch: string }[] = [];
  const deps: ApiDeps = {
    authorized: true,
    token: 't',
    repo: 'o/r',
    branch: 'master',
    fetch: async (_url, init) => {
      if (init?.method !== 'PUT')
        return Response.json({ sha: 'sha1', content });
      puts.push(JSON.parse(String(init.body)));
      return Response.json({ content: { sha: 'sha2' } }, { status: putStatus });
    },
    ...overrides,
  };
  return { deps, puts };
}
const get = () => new Request('https://x.test/api/courses');
const put = (body: unknown) =>
  new Request('https://x.test/api/courses', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
async function load(deps: ApiDeps) {
  const response = await handleCourses(get(), deps);
  return (await response.json()) as {
    sha: string;
    sections: EditableSection[];
  };
}

test('exige sesión', async () => {
  const { deps, puts } = setup({ authorized: false });
  assert.equal((await handleCourses(get(), deps)).status, 401);
  assert.equal((await handleCourses(put({}), deps)).status, 401);
  assert.equal(puts.length, 0);
});

test('publica un curso nuevo como commit con acentos intactos', async () => {
  const { deps, puts } = setup();
  const data = await load(deps);
  data.sections[0].groups[0].courses.push({
    Title: 'Reanimación',
    For: 'Enfermería',
    Date: '19 enero 2027',
    Link: 'https://www.inscribirme.com/nuevo',
  });
  const response = await handleCourses(put(data), deps);
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { sha: string }).sha, 'sha2');
  assert.equal(puts[0].branch, 'master');
  assert.match(puts[0].message, /\+ Reanimación · 19 enero 2027/);
  assert.match(
    Buffer.from(puts[0].content, 'base64').toString('utf8'),
    /"Title": "Reanimación"/,
  );
});

test('sin cambios no gasta un despliegue', async () => {
  const { deps, puts } = setup();
  const response = await handleCourses(put(await load(deps)), deps);
  assert.equal(response.status, 200);
  assert.equal(puts.length, 0);
});

test('rechaza datos inválidos, secciones alteradas y versiones antiguas', async () => {
  const { deps, puts } = setup();
  const status = async (body: unknown) =>
    (await handleCourses(put(body), deps)).status;
  const bad = await load(deps);
  bad.sections[0].groups[0].courses[0].Link = 'nada';
  assert.equal(await status(bad), 422);
  const missing = await load(deps);
  missing.sections.pop();
  assert.equal(await status(missing), 400);
  assert.equal(await status(null), 400);
  assert.equal(await status({ ...(await load(deps)), sha: 'vieja' }), 409);
  assert.equal(puts.length, 0);
});

test('traduce los fallos de GitHub', async () => {
  const { deps } = setup({
    fetch: async () => new Response('no', { status: 401 }),
  });
  assert.equal((await handleCourses(get(), deps)).status, 502);
  const conflict = setup({}, 409);
  const data = await load(conflict.deps);
  data.sections[0].description = 'Otra';
  assert.equal((await handleCourses(put(data), conflict.deps)).status, 409);
});
