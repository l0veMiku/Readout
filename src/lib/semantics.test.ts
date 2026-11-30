import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDataset } from './parse.ts';
import { semanticChanges } from './semantics.ts';

test('semantic audit derives every user-facing change from the dataset', () => {
  const base = buildDataset(
    [
      ['Q1', 'Q2', 'Q3', 'Q4'],
      ['1', '2', '3', '4'],
      ['2', '3', '4', '5'],
    ],
    'x.csv',
    'UTF-8',
  );
  const ds = {
    ...base,
    format: { ...base.format!, notes: ['测试导入说明'] },
    groups: [{ id: 'g1', title: '自选题组', questionIds: ['Q1', 'Q2'] }],
    questions: base.questions.map((q) => {
      if (q.id === 'Q1') return { ...q, groupId: 'g1', type: 'scale' as const, schema: { source: 'user' as const, confidence: 'high' as const, evidence: [] }, missingCodes: ['-1'], valueLabels: [{ value: '1', label: '低' }, { value: '2', label: '高' }] };
      if (q.id === 'Q2') return { ...q, groupId: 'g1', reversed: true };
      if (q.id === 'Q3') return { ...q, included: false };
      return q;
    }),
  };
  const changes = semanticChanges(ds);
  assert.ok(changes.some((c) => c.kind === 'type' && c.target === 'Q1' && c.detail.includes('量表')));
  assert.ok(changes.some((c) => c.kind === 'missing' && c.detail === '-1'));
  assert.ok(changes.some((c) => c.kind === 'labels' && c.detail.includes('1=低')));
  assert.ok(changes.some((c) => c.kind === 'group' && c.detail.includes('Q1') && c.detail.includes('Q2')));
  assert.ok(changes.some((c) => c.kind === 'reverse' && c.target === 'Q2'));
  assert.ok(changes.some((c) => c.kind === 'exclude' && c.detail.includes('Q3')));
  assert.ok(changes.some((c) => c.kind === 'import' && c.detail === '测试导入说明'));
});
