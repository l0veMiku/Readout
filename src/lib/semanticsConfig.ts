import type { Dataset, Question, QuestionType } from '../types.ts';
import { QUESTION_TYPES } from '../types.ts';
import { mergeQuestions } from './groups.ts';
import { withUserSchema } from './schemaInference.ts';

export const SEMANTIC_CONFIG_VERSION = 1;

export interface SemanticColumnConfig {
  type?: QuestionType;
  included?: boolean;
  missingCodes?: string[];
  valueLabels?: { value: string; label: string }[];
  reversed?: boolean;
  multiSeparator?: string;
}

export interface SemanticGroupConfig {
  title: string;
  columns: string[];
}

export interface SemanticConfig {
  version: typeof SEMANTIC_CONFIG_VERSION;
  columns: Record<string, SemanticColumnConfig>;
  groups?: SemanticGroupConfig[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every((x) => typeof x === 'string');
const labels = (value: unknown): value is { value: string; label: string }[] =>
  Array.isArray(value) && value.every((x) => isRecord(x) && typeof x.value === 'string' && typeof x.label === 'string');

/** 用原始列名而不是内部 id 做键；同一平台的另一份导出可直接复用。 */
export function exportSemanticConfig(dataset: Dataset): SemanticConfig {
  const columns: Record<string, SemanticColumnConfig> = {};
  for (const q of dataset.questions) {
    if (q.type === 'meta') continue;
    const item: SemanticColumnConfig = { type: q.type, included: q.included };
    if (q.missingCodes?.length) item.missingCodes = [...q.missingCodes];
    if (q.valueLabels?.length) item.valueLabels = q.valueLabels.map((x) => ({ ...x }));
    if (q.reversed) item.reversed = true;
    if (q.multiSeparator) item.multiSeparator = q.multiSeparator;
    columns[q.rawTitle] = item;
  }
  const groups = dataset.groups.map((g) => ({
    title: g.title,
    columns: g.questionIds.map((id) => dataset.questions.find((q) => q.id === id)?.rawTitle).filter((x): x is string => Boolean(x)),
  }));
  return { version: SEMANTIC_CONFIG_VERSION, columns, groups };
}

export function parseLabelRows(raw: string): { column: string; value: string; label: string }[] {
  const out: { column: string; value: string; label: string }[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length >= 3) {
      const [column, value, ...rest] = parts.map((x) => x.trim());
      if (column && value && rest.join('\t')) out.push({ column, value, label: rest.join('\t') });
      continue;
    }
    const at = line.indexOf(',');
    const at2 = at < 0 ? -1 : line.indexOf(',', at + 1);
    if (at > 0 && at2 > at) {
      const column = line.slice(0, at).trim();
      const value = line.slice(at + 1, at2).trim();
      const label = line.slice(at2 + 1).trim();
      if (column && value && label) out.push({ column, value, label });
    }
  }
  return out;
}

export function parseSemanticConfig(raw: string): SemanticConfig {
  const value: unknown = JSON.parse(raw);
  if (!isRecord(value) || value.version !== SEMANTIC_CONFIG_VERSION || !isRecord(value.columns)) {
    throw new Error(`语义配置版本不支持，需要 version=${SEMANTIC_CONFIG_VERSION}`);
  }
  const columns: Record<string, SemanticColumnConfig> = {};
  for (const [key, item] of Object.entries(value.columns)) {
    if (!isRecord(item)) continue;
    const next: SemanticColumnConfig = {};
    if (typeof item.type === 'string' && (QUESTION_TYPES as string[]).includes(item.type)) next.type = item.type as QuestionType;
    if (typeof item.included === 'boolean') next.included = item.included;
    if (strings(item.missingCodes)) next.missingCodes = item.missingCodes;
    if (labels(item.valueLabels)) next.valueLabels = item.valueLabels;
    if (typeof item.reversed === 'boolean') next.reversed = item.reversed;
    if (typeof item.multiSeparator === 'string') next.multiSeparator = item.multiSeparator;
    columns[key] = next;
  }
  const groups: SemanticGroupConfig[] = [];
  let hasGroups = false;
  if (Array.isArray(value.groups)) {
    hasGroups = true;
    for (const group of value.groups) {
      if (isRecord(group) && typeof group.title === 'string' && strings(group.columns) && group.columns.length >= 2) {
        groups.push({ title: group.title, columns: group.columns });
      }
    }
  }
  return { version: SEMANTIC_CONFIG_VERSION, columns, ...(hasGroups ? { groups } : {}) };
}

export interface AppliedSemantics {
  dataset: Dataset;
  applied: number;
  skipped: number;
}

/**
 * 按原始列名把语义覆盖到当前数据集。groups 存在时整体替换题组；
 * 不存在的列计入 skipped，不会被静默丢弃。
 */
export function applySemanticConfig(dataset: Dataset, config: SemanticConfig): AppliedSemantics {
  const byTitle = new Map(dataset.questions.map((q) => [q.rawTitle, q]));
  const patch = new Map<string, Question>();
  let applied = 0;
  let skipped = 0;

  for (const [title, item] of Object.entries(config.columns)) {
    const original = byTitle.get(title);
    if (!original) {
      skipped++;
      continue;
    }
    let q = original;
    if (item.type && item.type !== q.type) q = withUserSchema(q, item.type);
    if (typeof item.included === 'boolean') q = { ...q, included: item.included };
    if (item.missingCodes) q = { ...q, missingCodes: item.missingCodes.length ? [...item.missingCodes] : undefined };
    if (item.valueLabels) q = { ...q, valueLabels: item.valueLabels.length ? item.valueLabels.map((x) => ({ ...x })) : undefined };
    if (typeof item.reversed === 'boolean') q = { ...q, reversed: item.reversed || undefined };
    if (typeof item.multiSeparator === 'string') q = { ...q, multiSeparator: item.multiSeparator || undefined };
    patch.set(original.id, q);
    applied++;
  }

  const questions = dataset.questions.map((q) => patch.get(q.id) ?? q);
  let next: Dataset = { ...dataset, questions };
  // groups 明确出现在配置里才替换；只导入标签/缺失码时保留原题组。
  if (config.groups) {
    next = {
      ...next,
      groups: [],
      scores: undefined,
      scoreForms: undefined,
      questions: next.questions.map((q) => (q.groupId ? { ...q, groupId: undefined } : q)),
    };
    for (const group of config.groups) {
      const ids = group.columns.map((title) => byTitle.get(title)?.id).filter((id): id is string => Boolean(id));
      if (ids.length >= 2) next = mergeQuestions(next, ids, group.title);
    }
  }
  // 已经由配置写入 missingCodes 的列不再保留旧候选，避免界面继续提示“待确认”并在之后重复应用。
  if (next.missingCandidates) {
    const handled = new Set(next.questions.filter((q) => q.missingCodes?.length).map((q) => q.id));
    const remaining = next.missingCandidates
      .map((c) => ({ ...c, questionIds: c.questionIds.filter((id) => !handled.has(id)) }))
      .filter((c) => c.questionIds.length > 0);
    next = { ...next, missingCandidates: remaining.length > 0 ? remaining : undefined };
  }
  return { dataset: next, applied, skipped };
}
