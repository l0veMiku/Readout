import type { Dataset, Question, QuestionType } from '../types.ts';
import { likertRanks, numericValues } from './infer.ts';
import { reliability, scaleConsistent, scaleScore, scaleRange } from './reliability.ts';

const GROUP_TITLE_KEY = 'readout.schema-groups';
const CONTIGUOUS_TITLE = /^([A-Za-z]{1,6})\s*0*(\d{1,3})(?=\s|[：:、.\-]|$)/;
const NUMERIC_TITLE = /年龄|岁|小时|分钟|秒|天数|次数|金额|收入|工资|薪资|价格|费用|距离|身高|体重|得分|分数|成绩|数量|人数|时长|\bage\b|\bhours?\b|\bminutes?\b|\bamount\b|\bincome\b|\bprice\b|\bscore\b/i;

export interface GroupSuggestion {
  kind: 'group';
  id: string;
  prefix: string;
  count: number;
  title: string;
  questionIds: string[];
  confidence: 'high' | 'medium';
  evidence: string[];
  alpha: number | null;
  n: number | null;
}

export interface TypeSuggestion {
  kind: 'type';
  id: string;
  questionId: string;
  title: string;
  from: QuestionType;
  to: 'numeric';
  confidence: 'high' | 'medium';
  evidence: string[];
}

export type SchemaSuggestion = GroupSuggestion | TypeSuggestion;

type Memory = Record<string, string>;

// 只记结构，不记回答；key 是题号前缀 + 题数，例如 Q:10。
export function loadGroupTitles(): Memory {
  try {
    const raw = localStorage.getItem(GROUP_TITLE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => typeof v === 'string'));
  } catch {
    return {};
  }
}

export function rememberGroupTitle(prefix: string, count: number, title: string) {
  try {
    const next = { ...loadGroupTitles(), [`${prefix.toUpperCase()}:${count}`]: title.trim() };
    localStorage.setItem(GROUP_TITLE_KEY, JSON.stringify(next));
  } catch {
    /* 记不住就只影响下一次预填，不阻断分析。 */
  }
}

function scaleColumn(q: Question, rows: Record<string, string>[]) {
  const ranks = likertRanks(rows.map((r) => r[q.id]));
  return rows.map((r) => scaleScore(r[q.id], ranks));
}

function rangeLabel(questions: Question[], rows: Record<string, string>[]) {
  const range = scaleRange(questions.map((q) => scaleColumn(q, rows)));
  return range ? `${range.min}–${range.max} 分` : '取值不足';
}

function groupSuggestions(dataset: Dataset, rows: Record<string, string>[], memory: Memory): GroupSuggestion[] {
  const buckets = new Map<string, { q: Question; number: number }[]>();
  for (const q of dataset.questions) {
    if (!q.included || q.derived || q.groupId || q.type !== 'scale') continue;
    const match = CONTIGUOUS_TITLE.exec(q.rawTitle.trim());
    if (!match) continue;
    const prefix = match[1].toUpperCase();
    const number = Number(match[2]);
    if (!Number.isInteger(number)) continue;
    buckets.set(prefix, [...(buckets.get(prefix) ?? []), { q, number }]);
  }

  const suggestions: GroupSuggestion[] = [];
  for (const [prefix, entries] of buckets) {
    if (entries.length < 3) continue;
    const sorted = [...entries].sort((a, b) => a.number - b.number);
    const numbers = sorted.map((x) => x.number);
    if (new Set(numbers).size !== numbers.length) continue;
    if (numbers[numbers.length - 1] - numbers[0] + 1 !== numbers.length) continue; // 只建议连续题号块
    const questions = sorted.map((x) => x.q);
    const consistent = scaleConsistent(questions.map((q) => scaleColumn(q, rows)));
    if (!consistent) continue;
    const rel = reliability(questions, rows);
    const alpha = rel?.alpha ?? null;
    const remembered = memory[`${prefix}:${questions.length}`]?.trim();
    const title = remembered || `${prefix}${numbers[0]}–${prefix}${numbers[numbers.length - 1]}`;
    const evidence = [
      `连续题号 ${prefix}${numbers[0]}–${prefix}${numbers[numbers.length - 1]}`,
      rangeLabel(questions, rows),
      ...(alpha !== null ? [`α = ${alpha.toFixed(3)}`] : []),
      ...(alpha !== null && alpha < 0 ? ['α 为负，可能含反向题'] : []),
      ...(alpha !== null && alpha >= 0 && alpha < 0.7 ? ['α 偏低，接受后可检查反向题'] : []),
      ...(remembered ? ['沿用上次组名'] : []),
    ];
    suggestions.push({
      kind: 'group',
      id: `group:${prefix}:${questions.map((q) => q.id).join('|')}`,
      prefix,
      count: questions.length,
      title,
      questionIds: questions.map((q) => q.id),
      confidence: 'high',
      evidence,
      alpha,
      n: rel?.n ?? null,
    });
  }
  return suggestions;
}

function typeSuggestions(dataset: Dataset, rows: Record<string, string>[]): TypeSuggestion[] {
  const suggestions: TypeSuggestion[] = [];
  for (const q of dataset.questions) {
    if (!q.included || q.derived || q.groupId || q.type !== 'single') continue;
    const values = rows.map((r) => r[q.id] ?? '').filter((v) => v.trim() !== '');
    if (values.length === 0) continue;
    const nums = numericValues(values);
    if (nums.length !== values.length) continue;
    const distinct = new Set(nums);
    if (distinct.size < 5) continue;
    if (!NUMERIC_TITLE.test(q.title) && !NUMERIC_TITLE.test(q.rawTitle)) continue;
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    suggestions.push({
      kind: 'type',
      id: `type:${q.id}:numeric`,
      questionId: q.id,
      title: q.title,
      from: q.type,
      to: 'numeric',
      confidence: 'high',
      evidence: ['表头像数值题', `取值 ${min}–${max}，${distinct.size} 个不同值`],
    });
  }
  return suggestions;
}

export function suggestSchema(dataset: Dataset, rows: Record<string, string>[] = dataset.rows, memory: Memory = loadGroupTitles()): SchemaSuggestion[] {
  return [...groupSuggestions(dataset, rows, memory), ...typeSuggestions(dataset, rows)];
}
