import type { CourseItem } from '../data/types';
import {
  courseDateToIso,
  describeChanges,
  isoToCourseDate,
  normalize,
  repeatedLinks,
  validate,
} from '../lib/coursesModel';
import type {
  EditableGroup,
  EditableSection,
  ValidationError,
} from '../lib/coursesModel';

type ApiResult = {
  sha: string;
  sections: EditableSection[];
  published?: boolean;
};
type Child = Node | string;

const byId = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const statusBox = byId('status');
const loginForm = byId<HTMLFormElement>('login');
const editor = byId('editor');
const list = byId('sections');
const bar = byId('bar');
const dialog = byId<HTMLDialogElement>('dialog');
const confirmButton = byId<HTMLButtonElement>('dialog-confirm');
const titles = JSON.parse(document.body.dataset.titles ?? '{}') as Record<
  string,
  string
>;

let sha = '';
let saved: EditableSection[] = [];
let draft: EditableSection[] = [];
let errors: ValidationError[] = [];
let loaded = false;
let publishing = false;
const openPanels = new Set<string>();

// ---------- Utilidades de interfaz ----------

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function showStatus(
  message: string,
  kind: 'ok' | 'error' | 'info' = 'info',
): void {
  const colors = {
    ok: 'bg-green-100 text-green-900',
    error: 'bg-red-100 text-red-900',
    info: 'bg-blue-100 text-blue-900',
  };
  statusBox.className = `mb-6 rounded-lg px-4 py-3 ${colors[kind]}`;
  statusBox.textContent = message;
  statusBox.hidden = !message;
  if (message) statusBox.scrollIntoView({ block: 'center' });
}

function showView(view: 'none' | 'login' | 'editor'): void {
  loginForm.hidden = view !== 'login';
  editor.hidden = bar.hidden = view !== 'editor';
  byId('logout').hidden = view !== 'editor';
}

const button = (label: string, className: string, onclick: () => void) =>
  el('button', { type: 'button', textContent: label, className, onclick });

const LINK = 'text-sm font-medium text-blue-700 underline';
const DANGER = 'text-sm font-medium text-red-700 underline';

const today = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD local
const isPast = (course: CourseItem) => {
  const iso = courseDateToIso(course.Date);
  return iso !== null && iso < today();
};
const pendingChanges = () => describeChanges(saved, normalize(draft));

// ---------- API ----------

class RequestError extends Error {
  readonly status: number;
  readonly fields: ValidationError[];
  constructor(status: number, message: string, fields: ValidationError[] = []) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    errors?: ValidationError[];
  };
  if (response.ok) return body;
  throw new RequestError(
    response.status,
    response.status === 429
      ? 'Demasiados intentos. Espera unos minutos y vuelve a probar.'
      : (body.error ?? 'No se ha podido conectar. Inténtalo de nuevo.'),
    body.errors,
  );
}

function accept(result: ApiResult): void {
  sha = result.sha;
  saved = result.sections;
  draft = structuredClone(result.sections);
  errors = [];
  loaded = true;
}

function handleError(error: unknown): void {
  if (error instanceof RequestError) {
    if (error.status === 401) {
      showView('login');
      // Sin nada cargado es la primera visita: basta con el formulario
      showStatus(
        loaded
          ? 'La sesión ha caducado. Vuelve a entrar: tus cambios siguen aquí.'
          : '',
        'error',
      );
      return;
    }
    if (error.fields.length) {
      errors = error.fields;
      revealErrors();
    }
    showStatus(error.message, 'error');
    return;
  }
  showStatus('No se ha podido conectar. Inténtalo de nuevo.', 'error');
}

async function openEditor(): Promise<void> {
  if (!loaded) {
    showView('none');
    showStatus('Cargando cursos…');
    try {
      accept(await request<ApiResult>('/api/courses'));
    } catch (error) {
      handleError(error);
      return;
    }
  }
  showStatus('');
  showView('editor');
  render();
}

// ---------- Editor ----------

function field(
  label: string,
  path: string,
  control: HTMLInputElement | HTMLTextAreaElement,
): HTMLElement {
  control.dataset.path = path;
  control.className =
    'mt-1 w-full rounded-lg border border-gray-400 bg-white px-3 py-2 font-normal';
  const error = errors.find((item) => item.path === path);
  const wrapper = el(
    'label',
    { className: 'block text-sm font-medium' },
    label,
    control,
  );
  if (error) {
    const id = `error-${path}`;
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', id);
    control.classList.replace('border-gray-400', 'border-red-600');
    wrapper.append(
      el('span', {
        id,
        className: 'mt-1 block font-normal text-red-700',
        textContent: error.message,
      }),
    );
  }
  return wrapper;
}

function textInput(
  value: string,
  onChange: (value: string) => void,
  props: Partial<HTMLInputElement> = {},
): HTMLInputElement {
  const input = el('input', { type: 'text', value, ...props });
  input.addEventListener('input', () => {
    onChange(input.value);
    updateBar();
  });
  return input;
}

function panel(
  key: string,
  summary: Child[],
  className: string,
  ...body: Child[]
): HTMLDetailsElement {
  const details = el(
    'details',
    { className, open: openPanels.has(key) },
    el(
      'summary',
      {
        className:
          'flex cursor-pointer items-center justify-between gap-3 px-4 py-3 font-semibold',
      },
      ...summary,
    ),
    el('div', { className: 'space-y-4 px-4 pb-4' }, ...body),
  );
  details.addEventListener('toggle', () => {
    if (details.open) openPanels.add(key);
    else openPanels.delete(key);
  });
  return details;
}

const badge = (text: string, colors = 'bg-blue-100 text-blue-900') =>
  el('span', {
    className: `shrink-0 rounded-full px-2 py-1 text-xs font-medium ${colors}`,
    textContent: text,
  });

const countLabel = (n: number) => `${n} ${n === 1 ? 'edición' : 'ediciones'}`;

function renderCourse(
  group: EditableGroup,
  course: CourseItem,
  c: number,
  base: string,
): HTMLElement {
  const path = `${base}.${c}`;
  const date = textInput(
    courseDateToIso(course.Date) ?? '',
    (value) => (course.Date = isoToCourseDate(value)),
    { type: 'date' },
  );
  const audience = textInput(course.For, (value) => (course.For = value));
  audience.setAttribute('list', 'audiences');

  const actions = el(
    'div',
    { className: 'flex items-center gap-4' },
    button('Duplicar', LINK, () => {
      // Fecha y enlace vacíos: son lo que cambia entre ediciones
      group.courses.splice(c + 1, 0, { ...course, Date: '', Link: '' });
      changeStructure(`${base}.${c + 1}.Date`);
    }),
    button('Borrar', DANGER, () => {
      group.courses.splice(c, 1);
      changeStructure();
    }),
  );
  if (isPast(course))
    actions.prepend(badge('Ya ha pasado', 'bg-amber-100 text-amber-900'));

  return el(
    'div',
    {
      className:
        'grid gap-3 rounded-lg border border-gray-300 bg-gray-50 p-4 sm:grid-cols-2',
    },
    field(
      'Título',
      `${path}.Title`,
      textInput(course.Title, (value) => (course.Title = value)),
    ),
    field('Dirigido a', `${path}.For`, audience),
    field('Fecha', `${path}.Date`, date),
    field(
      'Enlace de inscripción',
      `${path}.Link`,
      textInput(course.Link, (value) => (course.Link = value), {
        type: 'url',
        placeholder: 'https://www.inscribirme.com/…',
      }),
    ),
    actions,
  );
}

function renderGroup(
  section: EditableSection,
  group: EditableGroup,
  s: number,
  g: number,
): HTMLElement {
  const base = `${s}.${g}`;
  const name = el('span', { textContent: group.name || 'Grupo sin nombre' });
  return panel(
    base,
    [name, badge(countLabel(group.courses.length))],
    'rounded-lg border border-gray-300 bg-white',
    field(
      'Nombre del grupo',
      `${base}.name`,
      textInput(group.name, (value) => {
        group.name = value;
        name.textContent = value || 'Grupo sin nombre';
      }),
    ),
    ...group.courses.map((course, c) => renderCourse(group, course, c, base)),
    el(
      'div',
      { className: 'flex flex-wrap justify-between gap-4' },
      button('+ Añadir edición', LINK, () => {
        const last = group.courses.at(-1);
        group.courses.push({
          Title: last?.Title ?? group.name,
          For: last?.For ?? 'Profesionales urgencias',
          Date: '',
          Link: '',
        });
        changeStructure(`${base}.${group.courses.length - 1}.Date`);
      }),
      button('Borrar grupo', DANGER, () => {
        const total = group.courses.length;
        if (
          total &&
          !confirm(`¿Borrar "${group.name}" y ${countLabel(total)}?`)
        )
          return;
        section.groups.splice(g, 1);
        openPanels.clear();
        openPanels.add(`${s}`);
        changeStructure();
      }),
    ),
  );
}

function renderSection(section: EditableSection, s: number): HTMLElement {
  const total = section.groups.reduce((n, g) => n + g.courses.length, 0);
  const description = el('textarea', { value: section.description, rows: 4 });
  description.addEventListener('input', () => {
    section.description = description.value;
    updateBar();
  });
  return panel(
    `${s}`,
    [titles[section.key] ?? section.key, badge(countLabel(total))],
    'rounded-xl border border-gray-300 bg-white shadow-sm',
    field('Descripción de la sección', `${s}.description`, description),
    ...section.groups.map((group, g) => renderGroup(section, group, s, g)),
    button('+ Añadir grupo de cursos', LINK, () => {
      section.groups.push({ name: '', courses: [] });
      const base = `${s}.${section.groups.length - 1}`;
      openPanels.add(base);
      changeStructure(`${base}.name`);
    }),
  );
}

function updateBar(): void {
  const total = pendingChanges().length;
  byId('pending').textContent = total
    ? 'Tienes cambios sin publicar.'
    : 'No hay cambios pendientes.';
  byId<HTMLButtonElement>('publish').disabled = !total;
  byId<HTMLButtonElement>('remove-past').disabled = !draft.some((s) =>
    s.groups.some((g) => g.courses.some(isPast)),
  );
}

function render(focusPath?: string): void {
  list.replaceChildren(...draft.map(renderSection));
  const audiences = new Set(
    draft.flatMap((s) => s.groups.flatMap((g) => g.courses.map((c) => c.For))),
  );
  byId('audiences').replaceChildren(
    ...[...audiences].filter(Boolean).map((value) => el('option', { value })),
  );
  updateBar();
  if (focusPath)
    list.querySelector<HTMLElement>(`[data-path="${focusPath}"]`)?.focus();
}

/** Tras añadir o borrar, los índices de los errores ya no son válidos. */
function changeStructure(focusPath?: string): void {
  errors = [];
  render(focusPath);
}

function revealErrors(): void {
  for (const { path } of errors) {
    const [s, g] = path.split('.');
    openPanels.add(s);
    if (g !== 'description') openPanels.add(`${s}.${g}`);
  }
  render(errors[0]?.path);
}

// ---------- Vista previa y publicación ----------

function openDialog(title: string, body: Child[], canConfirm: boolean): void {
  byId('dialog-title').textContent = title;
  byId('dialog-body').replaceChildren(...body);
  confirmButton.hidden = !canConfirm;
  dialog.showModal();
  dialog.scrollTop = 0; // el foco inicial la desplaza hasta los botones
}

function previewCourse(course: CourseItem): HTMLElement {
  return el(
    'div',
    { className: 'rounded-2xl border border-gray-200 p-4 shadow-md' },
    el('p', { className: 'font-semibold', textContent: course.Title }),
    el('p', {
      className: 'text-sm text-gray-600',
      textContent: `Dirigido a: ${course.For}`,
    }),
    el('p', {
      className: 'mt-2 text-sm text-gray-600',
      textContent: `Fecha: ${course.Date || '(sin fecha)'}`,
    }),
    el('p', {
      className: 'mt-2 text-sm break-all text-blue-700',
      textContent: course.Link || '(sin enlace)',
    }),
  );
}

function showPreview(): void {
  const body = normalize(draft).map((section) =>
    el(
      'section',
      { className: 'mb-8' },
      el('h3', {
        className: 'text-lg font-bold',
        textContent: titles[section.key] ?? section.key,
      }),
      el('p', {
        className: 'mb-3 text-sm text-gray-600 italic',
        textContent: section.description,
      }),
      ...section.groups.flatMap((group) => [
        el('h4', {
          className: 'mt-4 mb-2 font-semibold',
          textContent: `${group.name} (${countLabel(group.courses.length)})`,
        }),
        group.courses.length
          ? el(
              'div',
              { className: 'grid gap-3 sm:grid-cols-2' },
              ...group.courses.map(previewCourse),
            )
          : el('p', {
              className: 'text-sm text-gray-600 italic',
              textContent: 'No hay cursos disponibles en este momento.',
            }),
      ]),
    ),
  );
  openDialog('Vista previa', body, false);
}

function askToPublish(): void {
  errors = validate(draft);
  if (errors.length) {
    showStatus(
      `Hay ${errors.length === 1 ? 'un campo' : `${errors.length} campos`} por corregir, marcados en rojo.`,
      'error',
    );
    revealErrors();
    return;
  }
  showStatus('');
  render();

  const body: Child[] = [
    el(
      'ul',
      { className: 'space-y-1 text-sm break-words' },
      ...pendingChanges().map((text) => el('li', { textContent: text })),
    ),
  ];
  const repeated = repeatedLinks(draft);
  if (repeated.length)
    body.push(
      el('p', {
        className: 'mt-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-900',
        textContent: `Atención: hay cursos con el mismo enlace de inscripción (${repeated.join(', ')}). Comprueba que es correcto.`,
      }),
    );
  openDialog('Se van a publicar estos cambios', body, true);
}

async function publish(): Promise<void> {
  if (publishing) return;
  publishing = true;
  confirmButton.disabled = true;
  confirmButton.textContent = 'Publicando…';
  try {
    const result = await request<ApiResult>('/api/courses', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sha, sections: draft }),
    });
    accept(result);
    render();
    showStatus(
      result.published
        ? 'Cambios guardados. La web se actualizará en unos minutos.'
        : 'No había cambios que publicar.',
      'ok',
    );
  } catch (error) {
    handleError(error);
  } finally {
    publishing = false;
    confirmButton.disabled = false;
    confirmButton.textContent = 'Publicar ahora';
    dialog.close();
  }
}

// ---------- Sesión ----------

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = byId<HTMLButtonElement>('login-submit');
  const data = new FormData(loginForm);
  submit.disabled = true;
  try {
    await request('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user: data.get('user'),
        password: data.get('password'),
      }),
    });
    loginForm.reset();
    await openEditor();
  } catch (error) {
    showStatus(
      error instanceof RequestError
        ? error.message
        : 'No se ha podido conectar. Inténtalo de nuevo.',
      'error',
    );
  } finally {
    submit.disabled = false;
  }
});

byId('logout').addEventListener('click', async () => {
  if (loaded && pendingChanges().length) {
    if (!confirm('Tienes cambios sin publicar. ¿Salir y perderlos?')) return;
  }
  try {
    await request('/api/session', { method: 'DELETE' });
    loaded = false;
    location.reload();
  } catch (error) {
    handleError(error);
  }
});

byId('remove-past').addEventListener('click', () => {
  for (const section of draft)
    for (const group of section.groups)
      group.courses = group.courses.filter((course) => !isPast(course));
  changeStructure();
});
byId('preview').addEventListener('click', showPreview);
byId('publish').addEventListener('click', askToPublish);
byId('dialog-close').addEventListener('click', () => dialog.close());
confirmButton.addEventListener('click', publish);

window.addEventListener('beforeunload', (event) => {
  if (loaded && pendingChanges().length) event.preventDefault();
});

void openEditor();
