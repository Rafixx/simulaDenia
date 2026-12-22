import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  courseDateToIso,
  describeChanges,
  isoToCourseDate,
  normalize,
  repeatedLinks,
  serialize,
  toEditable,
  validate,
} from '../src/lib/coursesModel.ts';
import type { CoursesFile } from '../src/lib/coursesModel.ts';
import { fixture } from './fixture.ts';

const load = () => toEditable(fixture);

test('convierte fechas en ambos sentidos y rechaza las inexistentes', () => {
  assert.equal(isoToCourseDate('2027-01-09'), '9 enero 2027');
  assert.equal(isoToCourseDate(''), '');
  assert.equal(courseDateToIso('20 Enero 2026'), '2026-01-20');
  assert.equal(courseDateToIso('31 febrero 2027'), null);
  assert.equal(courseDateToIso('12 setiembre 2026'), null);
});

test('el courses.json del repo es válido y no pierde datos al editarlo', () => {
  const file = JSON.parse(
    readFileSync(new URL('../src/data/courses.json', import.meta.url), 'utf8'),
  ) as CoursesFile;
  const sections = toEditable(file);
  assert.deepEqual(validate(sections), []);
  const saved = JSON.parse(serialize(sections)) as CoursesFile;
  assert.deepEqual(saved, file);
  assert.deepEqual(Object.keys(saved), Object.keys(file));
});

test('ordena por fecha y limpia espacios', () => {
  const sections = load();
  const [first, second] = sections[0].groups[0].courses;
  sections[0].groups[0].courses = [second, { ...first, Title: '  RCP  x ' }];
  const courses = normalize(sections)[0].groups[0].courses;
  assert.equal(courses[0].Title, 'RCP x');
  assert.equal(courses[0].Date, first.Date);
});

test('señala el campo exacto con error', () => {
  const sections = load();
  Object.assign(sections[0].groups[0].courses[1], {
    Date: '',
    Link: 'javascript:alert(1)',
  });
  sections[1].groups[1].name = sections[1].groups[0].name.toLowerCase();
  sections[2].groups[0].name = 'Descripción';
  assert.deepEqual(
    validate(sections).map((error) => error.path),
    ['0.0.1.Date', '0.0.1.Link', '1.1.name', '2.0.name'],
  );
});

test('resume los cambios y detecta enlaces repetidos', () => {
  const sections = load();
  const [first] = sections[0].groups[0].courses;
  sections[0].groups[0].courses.push({ ...first, Date: '19 enero 2027' });
  assert.deepEqual(repeatedLinks(sections), [first.Link]);
  const changes = describeChanges(load(), sections);
  assert.equal(changes.length, 1);
  assert.match(changes[0], /^\+ RCP · 19 enero 2027/);
  assert.deepEqual(describeChanges(load(), load()), []);
});
