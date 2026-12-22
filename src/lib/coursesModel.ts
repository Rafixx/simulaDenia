/**
 * Modelo editable de `courses.json`, compartido por el panel (navegador) y la
 * función de Netlify (servidor). Sin dependencias de DOM ni de Node.
 */
import type { CourseItem, SectionWithGroups } from '../data/types';

export type EditableGroup = { name: string; courses: CourseItem[] };
export type EditableSection = {
  key: string;
  description: string;
  groups: EditableGroup[];
};
export type ValidationError = { path: string; message: string };
export type CoursesFile = Record<string, SectionWithGroups>;

const DESCRIPTION_KEY = 'Descripción';
const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const MAX_TEXT = 200;
const MAX_DESCRIPTION = 2000;
const MAX_ITEMS = 100;

/** "2027-01-19" → "19 enero 2027" (formato que muestra la web). */
export function isoToCourseDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const name = MONTHS[month - 1];
  return year && name && day ? `${day} ${name} ${year}` : '';
}

/** "19 enero 2027" → "2027-01-19"; null si no es una fecha real. */
export function courseDateToIso(text: string): string | null {
  const match = /^(\d{1,2}) ([a-z]+) (\d{4})$/.exec(text.trim().toLowerCase());
  if (!match) return null;
  const day = Number(match[1]);
  const month = MONTHS.indexOf(match[2]);
  const year = Number(match[3]);
  if (month < 0) return null;
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function toEditable(file: CoursesFile): EditableSection[] {
  return Object.entries(file).map(([key, section]) => ({
    key,
    description: section[DESCRIPTION_KEY],
    groups: Object.entries(section).flatMap(([name, value]) =>
      name !== DESCRIPTION_KEY && Array.isArray(value)
        ? [{ name, courses: value.map((course) => ({ ...course })) }]
        : [],
    ),
  }));
}

/** Limpia espacios y ordena cada grupo por fecha. */
export function normalize(sections: EditableSection[]): EditableSection[] {
  const clean = (text: string) => text.trim().replace(/\s+/g, ' ');
  const byDate = (a: CourseItem, b: CourseItem) =>
    (courseDateToIso(a.Date) ?? '').localeCompare(
      courseDateToIso(b.Date) ?? '',
    );
  return sections.map((section) => ({
    key: section.key,
    description: clean(section.description),
    groups: section.groups.map((group) => ({
      name: clean(group.name),
      courses: group.courses
        .map((course) => ({
          Title: clean(course.Title),
          For: clean(course.For),
          Date: clean(course.Date).toLowerCase(),
          Link: course.Link.trim(),
        }))
        .sort(byDate),
    })),
  }));
}

export function serialize(sections: EditableSection[]): string {
  const file = Object.fromEntries(
    sections.map((section) => [
      section.key,
      Object.fromEntries<string | CourseItem[]>([
        [DESCRIPTION_KEY, section.description],
        ...section.groups.map((group): [string, CourseItem[]] => [
          group.name,
          group.courses,
        ]),
      ]),
    ]),
  );
  return JSON.stringify(file, null, 2) + '\n';
}

/** Comprueba la forma de un cuerpo JSON no fiable antes de validarlo. */
export function isEditableSections(value: unknown): value is EditableSection[] {
  const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  const isCourse = (v: unknown) =>
    isRecord(v) &&
    [v.Title, v.For, v.Date, v.Link].every((f) => typeof f === 'string');
  const isGroup = (v: unknown) =>
    isRecord(v) &&
    typeof v.name === 'string' &&
    Array.isArray(v.courses) &&
    v.courses.every(isCourse);
  return (
    Array.isArray(value) &&
    value.every(
      (v) =>
        isRecord(v) &&
        typeof v.key === 'string' &&
        typeof v.description === 'string' &&
        Array.isArray(v.groups) &&
        v.groups.every(isGroup),
    )
  );
}

function isHttpsUrl(text: string): boolean {
  return (
    /^https:\/\/\S+$/i.test(text) &&
    URL.canParse(text) &&
    new URL(text).hostname.includes('.')
  );
}

/** `path` identifica el campo: "sección.grupo.curso.campo" (índices). */
export function validate(sections: EditableSection[]): ValidationError[] {
  const errors: ValidationError[] = [];
  const text = (path: string, value: string, label: string, max: number) => {
    if (!value.trim()) errors.push({ path, message: `Falta ${label}.` });
    else if (value.length > max)
      errors.push({ path, message: `Texto demasiado largo (máx. ${max}).` });
  };

  sections.forEach((section, s) => {
    text(
      `${s}.description`,
      section.description,
      'la descripción',
      MAX_DESCRIPTION,
    );
    if (section.groups.length > MAX_ITEMS)
      errors.push({ path: `${s}.description`, message: 'Demasiados grupos.' });

    const seen = new Set<string>();
    section.groups.forEach((group, g) => {
      const path = `${s}.${g}.name`;
      const name = group.name.trim().replace(/\s+/g, ' ').toLowerCase();
      text(path, group.name, 'el nombre del grupo', MAX_TEXT);
      if (name === DESCRIPTION_KEY.toLowerCase() || /^\d+$/.test(name))
        errors.push({ path, message: 'Ese nombre de grupo no es válido.' });
      else if (name && seen.has(name))
        errors.push({ path, message: 'Ya hay otro grupo con este nombre.' });
      seen.add(name);
      if (group.courses.length > MAX_ITEMS)
        errors.push({ path, message: 'Demasiados cursos en el grupo.' });

      group.courses.forEach((course, c) => {
        const base = `${s}.${g}.${c}`;
        text(`${base}.Title`, course.Title, 'el título', MAX_TEXT);
        text(`${base}.For`, course.For, 'a quién va dirigido', MAX_TEXT);
        if (!courseDateToIso(course.Date))
          errors.push({
            path: `${base}.Date`,
            message: 'Elige una fecha válida.',
          });
        if (!isHttpsUrl(course.Link.trim()) || course.Link.length > 500)
          errors.push({
            path: `${base}.Link`,
            message: 'Pega el enlace completo, empezando por https://',
          });
      });
    });
  });
  return errors;
}

/** Enlaces usados en más de un curso: casi siempre un olvido al duplicar. */
export function repeatedLinks(sections: EditableSection[]): string[] {
  const links = sections.flatMap((s) =>
    s.groups.flatMap((g) => g.courses.map((c) => c.Link.trim())),
  );
  return [...new Set(links.filter((l, i) => l && links.indexOf(l) !== i))];
}

/** Resumen legible de los cambios, para confirmar y para el commit. */
export function describeChanges(
  before: EditableSection[],
  after: EditableSection[],
): string[] {
  const changes: string[] = [];
  const line = (course: CourseItem) =>
    `${course.Title} · ${course.Date} · ${course.For} · ${course.Link}`;

  for (const next of after) {
    const prev = before.find((section) => section.key === next.key);
    if (!prev) continue;
    if (prev.description !== next.description)
      changes.push(`${next.key}: descripción modificada`);

    const names = new Set(
      [...prev.groups, ...next.groups].map((group) => group.name),
    );
    for (const name of names) {
      const oldGroup = prev.groups.find((group) => group.name === name);
      const newGroup = next.groups.find((group) => group.name === name);
      if (!oldGroup) changes.push(`Nuevo grupo: ${name}`);
      if (!newGroup) changes.push(`Grupo eliminado: ${name}`);
      const oldLines = (oldGroup?.courses ?? []).map(line);
      const newLines = (newGroup?.courses ?? []).map(line);
      for (const text of oldLines)
        if (!newLines.includes(text)) changes.push(`− ${text}`);
      for (const text of newLines)
        if (!oldLines.includes(text)) changes.push(`+ ${text}`);
    }
  }
  if (!changes.length && serialize(before) !== serialize(after))
    changes.push('Cambios de orden o duplicados');
  return changes;
}
