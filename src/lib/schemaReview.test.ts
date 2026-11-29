import assert from 'node:assert/strict';
import test from 'node:test';
import type { Dataset, Question } from '../types.ts';
import { suggestSchema } from './schemaReview.ts';

const question = (id: string, type: Question['type'] = 'scale'): Question => ({
  id,
  title: id,
  rawTitle: id,
  type,
  included: true,
});

const dataset = (questions: Question[], rows: Record<string, string>[]): Dataset => ({
  fileName: 'test.csv',
  importedAt: '2026-11-29T00:00:00.000Z',
  encoding: 'UTF-8',
  skippedRows: 0,
  headers: questions.map((q) => q.id),
  rows,
  questions,
  groups: [],
});

const scaleRows = Array.from({ length: 40 }, (_, i) =>
  Object.fromEntries(Array.from({ length: 10 }, (_, j) => [`Q${j + 1}`, String(1 + ((i + j * 3) % 4))])),
);

const q1to10 = Array.from({ length: 10 }, (_, i) => question(`Q${i + 1}`));

test('suggests a contiguous scale block with a remembered title', () => {
  const s = suggestSchema(dataset(q1to10, scaleRows), scaleRows, { 'Q:10': '自尊量表' });
  const group = s.find((x) => x.kind === 'group');
  assert.ok(group);
  assert.deepEqual(group.questionIds, q1to10.map((q) => q.id));
  assert.equal(group.title, '自尊量表');
  assert.match(group.evidence.join(' '), /α =/);
});

test('does not group a non-contiguous block', () => {
  const questions = [question('Q1'), question('Q2'), question('Q4')];
  const s = suggestSchema(dataset(questions, scaleRows), scaleRows, {});
  assert.equal(s.some((x) => x.kind === 'group'), false);
});

test('suggests numeric for an age-like single choice column', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ age: String(15 + (i % 8)) }));
  const s = suggestSchema(dataset([question('age', 'single')], rows), rows, {});
  assert.deepEqual(s.map((x) => x.kind), ['type']);
  const suggestion = s[0];
  assert.equal(suggestion.kind, 'type');
  if (suggestion.kind === 'type') assert.equal(suggestion.to, 'numeric');
});
