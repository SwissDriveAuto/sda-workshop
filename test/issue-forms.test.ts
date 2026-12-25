/** The issue forms against the rules of GitHub for them, and against what `from-issue` reads. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { LICENCES, OWN_WORK } from 'your-map-your-rules/tools/object-check';
import { SHOWN_LABEL } from '../src/addresses.ts';
import { t } from '../src/i18n.ts';
import { KIND_TEXT, OFFERED_KINDS } from '../src/kinds.ts';
import { LEVEL_TEXT } from '../src/needs-page.ts';
import { CONFIRMATIONS, FIELDS, NEED_CONFIRMATIONS, NEED_FIELDS, REAL_NO, REAL_YES, type Field } from '../tools/objects/issue-form.ts';

const folder = path.join(import.meta.dirname, '..', '.github', 'ISSUE_TEMPLATE');
const KEYS: Record<string, readonly string[]> = {
  markdown: ['value'],
  input: ['label', 'description', 'placeholder', 'value'],
  textarea: ['label', 'description', 'placeholder', 'value', 'render'],
  dropdown: ['label', 'description', 'options', 'multiple', 'default'],
  checkboxes: ['label', 'description', 'options'],
  upload: ['label', 'description'],
};
const unique = (values: unknown[]): boolean => new Set(values).size === values.length;

const forms = [
  ['new-object.yml', ['zip', 'credit', 'licence', 'sources', 'real', 'confirm']],
  ['better-object.yml', ['id', 'better', 'zip', 'credit', 'licence', 'sources', 'real', 'confirm']],
] as const satisfies readonly (readonly [string, readonly Field[]])[];

for (const [file, fields] of forms) test(`${file} is a valid form with the fields that are read`, () => {
  const form = parse(readFileSync(path.join(folder, file), 'utf8'));
  for (const key of ['name', 'description']) assert.ok(typeof form[key] === 'string' && form[key], key);
  for (const key of Object.keys(form)) assert.ok(['name', 'description', 'title', 'body'].includes(key), `${key}: no labels, the repository has none for objects`);
  const inputs = form.body.filter((e: any) => e.type !== 'markdown');
  assert.ok(unique(inputs.map((e: any) => e.id)));
  assert.ok(unique(inputs.map((e: any) => e.attributes.label)));
  for (const element of form.body) {
    assert.ok(element.type in KEYS, element.type);
    for (const key of Object.keys(element.attributes)) assert.ok(KEYS[element.type]!.includes(key), `${element.type}: ${key}`);
    if (element.type === 'markdown') assert.ok(element.attributes.value && !('id' in element));
    else assert.ok(/^[A-Za-z0-9_-]+$/.test(element.id) && element.attributes.label);
    if (element.type === 'dropdown') assert.ok(element.attributes.options.length && unique(element.attributes.options));
    if (element.type !== 'markdown' && element.type !== 'checkboxes') assert.equal(element.validations.required, true, element.id);
  }
  const byId = new Map<string, any>(inputs.map((e: any) => [e.id, e]));
  assert.deepEqual([...byId.keys()], fields);
  for (const field of fields) assert.equal(byId.get(field).attributes.label, FIELDS[field]);
  assert.equal(byId.get('zip').validations.accept, '.zip');
  // every licence that a model may have, first those for own work
  assert.deepEqual(byId.get('licence').attributes.options, [...new Set([...OWN_WORK, ...Object.keys(LICENCES)])].filter((id) => !LICENCES[id]!.data).map((id) => LICENCES[id]!.name));
  for (const id of OWN_WORK) assert.ok(byId.get('licence').attributes.description.includes(LICENCES[id]!.name), id);
  assert.deepEqual(byId.get('real').attributes.options, [REAL_YES, REAL_NO]);
  assert.deepEqual(byId.get('confirm').attributes.options, CONFIRMATIONS.map((label) => ({ label, required: true })));
});

for (const [file, label] of [['wish.yml', 'wish'], ['needs-work.yml', 'improve']] as const) test(`${file} is a valid form with the fields that are read`, () => {
  const form = parse(readFileSync(path.join(folder, file), 'utf8'));
  for (const key of ['name', 'description']) assert.ok(typeof form[key] === 'string' && form[key], key);
  for (const key of Object.keys(form)) assert.ok(['name', 'description', 'title', 'labels', 'body'].includes(key), key);
  assert.deepEqual(form.labels, [label]);
  assert.ok(!form.labels.includes(SHOWN_LABEL), 'only a maintainer shows an entry');
  for (const element of form.body) {
    assert.ok(element.type in KEYS, element.type);
    for (const key of Object.keys(element.attributes)) assert.ok(KEYS[element.type]!.includes(key), `${element.type}: ${key}`);
    if (element.type !== 'markdown' && element.type !== 'checkboxes') assert.equal(element.validations.required, true, element.id);
  }
  const inputs = form.body.filter((e: any) => e.type !== 'markdown');
  assert.deepEqual(inputs.map((e: any) => [e.id, e.attributes.label]), Object.entries(NEED_FIELDS));
  const byId = new Map<string, any>(inputs.map((e: any) => [e.id, e]));
  assert.deepEqual(byId.get('kind').attributes.options, OFFERED_KINDS.map((kind) => t(KIND_TEXT[kind])));
  assert.deepEqual(byId.get('level').attributes.options, Object.values(LEVEL_TEXT).map((key) => t(key)));
  assert.deepEqual(byId.get('confirm').attributes.options, NEED_CONFIRMATIONS.map((option) => ({ label: option, required: true })));
});

test('the names of the templates differ, and the task template is still there', () => {
  const task = readFileSync(path.join(folder, 'task.md'), 'utf8').match(/^name: (.+)$/m)![1];
  assert.ok(unique([task, ...[...forms.map(([file]) => file), 'wish.yml', 'needs-work.yml'].map((file) => parse(readFileSync(path.join(folder, file), 'utf8')).name)]));
});
