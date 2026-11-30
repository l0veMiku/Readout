import type { Dataset, Question } from '../types.ts';
import { TYPE_LABELS } from '../types.ts';

export interface SemanticChange {
  target: string;
  kind: 'type' | 'missing' | 'labels' | 'group' | 'reverse' | 'exclude' | 'import';
  detail: string;
}

const titleOf = (q: Question) => q.subTitle ?? q.title;

export function semanticChanges(dataset: Dataset): SemanticChange[] {
  const changes: SemanticChange[] = [];

  for (const q of dataset.questions) {
    if (q.schema?.source === 'user') {
      const from = q.inferredType && q.inferredType !== q.type ? `${TYPE_LABELS[q.inferredType]} → ` : '';
      changes.push({ target: q.title, kind: 'type', detail: `${from}${TYPE_LABELS[q.type]}` });
    }
  }
  for (const q of dataset.questions) {
    if (q.missingCodes?.length) changes.push({ target: q.title, kind: 'missing', detail: q.missingCodes.join(' / ') });
  }
  for (const q of dataset.questions) {
    if (q.valueLabels?.length) {
      changes.push({
        target: q.title,
        kind: 'labels',
        detail: q.valueLabels.map((x) => `${x.value}=${x.label}`).join('；'),
      });
    }
  }
  for (const g of dataset.groups) {
    const order = new Map(g.questionIds.map((id, i) => [id, i]));
    const members = dataset.questions.filter((q) => q.groupId === g.id).sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    if (members.length > 0) changes.push({ target: `题组「${g.title}」`, kind: 'group', detail: members.map(titleOf).join('、') });
  }
  for (const q of dataset.questions) {
    if (q.reversed) changes.push({ target: q.title, kind: 'reverse', detail: '按反向计分' });
  }
  const excluded = dataset.questions.filter((q) => !q.included && q.type !== 'meta');
  if (excluded.length > 0) changes.push({ target: '未纳入分析', kind: 'exclude', detail: excluded.map(titleOf).join('、') });
  if (dataset.format?.notes.length) {
    for (const detail of dataset.format.notes) changes.push({ target: '导入处理', kind: 'import', detail });
  }
  return changes;
}

export const SEMANTIC_LABELS: Record<SemanticChange['kind'], string> = {
  type: '题型',
  missing: '缺失码',
  labels: '值标签',
  group: '题组',
  reverse: '反向计分',
  exclude: '未纳入',
  import: '导入',
};
