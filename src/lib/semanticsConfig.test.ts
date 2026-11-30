import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDataset } from './parse.ts';
import { applySemanticConfig, exportSemanticConfig, parseLabelRows, parseSemanticConfig } from './semanticsConfig.ts';

const make = () =>
  buildDataset(
    [
      ['Q1', 'Q2', 'Q3'],
      ['1', '2', '3'],
      ['2', '3', '1'],
    ],
    'x.csv',
    'UTF-8',
  );

test('semantic config round-trips labels, missing codes, types and groups by raw title', () => {
  const ds = make();
  const configured = {
    ...ds,
    groups: [{ id: 'g', title: '自选题组', questionIds: ['Q1', 'Q2'] }],
    questions: ds.questions.map((q) => {
      if (q.id === 'Q1') return { ...q, groupId: 'g', type: 'scale' as const, missingCodes: ['-1'], valueLabels: [{ value: '1', label: '低' }], reversed: true, multiSeparator: '|' };
      if (q.id === 'Q2') return { ...q, groupId: 'g', included: false };
      return q;
    }),
  };
  const exported = exportSemanticConfig(configured);
  const parsed = parseSemanticConfig(JSON.stringify(exported));
  const applied = applySemanticConfig(make(), parsed);
  assert.equal(applied.applied, 3);
  assert.equal(applied.skipped, 0);
  assert.equal(applied.dataset.groups[0].title, '自选题组');
  assert.deepEqual(applied.dataset.groups[0].questionIds, ['Q1', 'Q2']);
  const q1 = applied.dataset.questions.find((q) => q.id === 'Q1')!;
  assert.equal(q1.type, 'scale');
  assert.deepEqual(q1.missingCodes, ['-1']);
  assert.deepEqual(q1.valueLabels, [{ value: '1', label: '低' }]);
  assert.equal(q1.reversed, true);
  assert.equal(q1.multiSeparator, '|');
  assert.equal(applied.dataset.questions.find((q) => q.id === 'Q2')!.included, false);
});

test('unmatched semantic columns are reported instead of silently dropped', () => {
  const config = parseSemanticConfig(JSON.stringify({ version: 1, columns: { NOPE: { type: 'scale' } }, groups: [] }));
  const result = applySemanticConfig(make(), config);
  assert.equal(result.applied, 0);
  assert.equal(result.skipped, 1);
});

test('bulk label rows accept tab-separated rows and keep commas inside labels', () => {
  assert.deepEqual(parseLabelRows('Q1\t1\t男\nQ1\t2\t女, 其他'), [
    { column: 'Q1', value: '1', label: '男' },
    { column: 'Q1', value: '2', label: '女, 其他' },
  ]);
  assert.deepEqual(parseLabelRows('Q1,1,男'), [{ column: 'Q1', value: '1', label: '男' }]);
});
