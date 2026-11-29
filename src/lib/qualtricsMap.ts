import type { Dataset, Question } from '../types.ts';
import { parseCsv } from './parse.ts';

export type QuestionMap = Record<string, string>;

// Qualtrics 的 *_questions.csv：qid, qnames, question, force_resp。
// 只依赖 qnames 与 question 两列，列顺序可变。
export function parseQualtricsQuestions(text: string): QuestionMap {
  const rows = parseCsv(text.replace(/^\ufeff/, ''));
  if (rows.length < 2) return {};
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const nameIdx = header.indexOf('qnames');
  const textIdx = header.indexOf('question');
  if (nameIdx < 0 || textIdx < 0) return {};
  const map: QuestionMap = {};
  for (const row of rows.slice(1)) {
    const name = (row[nameIdx] ?? '').trim();
    const question = (row[textIdx] ?? '').trim();
    if (name && question) map[name] = question;
  }
  return map;
}

function baseName(raw: string) {
  // Q5【1】/Q5_1/Q6_9_TEXT 都归到 Q5 或 Q6；先查完整名，再回退。
  const m = /^(Q\d+(?:_\d+)?)/.exec(raw);
  return m ? m[1] : null;
}

function mappedTitle(raw: string, map: QuestionMap) {
  return map[raw] ?? map[baseName(raw) ?? ''] ?? null;
}

// 把题干写回题目与题组；题型、统计和用户修改保持不变。
export function applyQuestionMap(dataset: Dataset, map: QuestionMap): Dataset {
  let changed = 0;
  const questions: Question[] = dataset.questions.map((q) => {
    const title = mappedTitle(q.rawTitle, map);
    if (!title) return q;
    changed++;
    return {
      ...q,
      title: q.subTitle ? `${title} · ${q.subTitle}` : title,
      schema: q.schema
        ? {
            ...q.schema,
            evidence: q.schema.evidence.map((e) => (e.includes('未找到题干') ? 'Qualtrics 题干映射' : e)),
          }
        : q.schema,
    };
  });
  const groups = dataset.groups.map((g) => (map[g.title] ? { ...g, title: map[g.title] } : g));
  if (changed === 0) return dataset;
  const notes = (dataset.format?.notes ?? []).filter((n) => !n.startsWith('题干映射'));
  notes.push(`题干映射：${changed} 道题`);
  return {
    ...dataset,
    questions,
    groups,
    format: dataset.format ? { ...dataset.format, notes } : dataset.format,
  };
}


// 一次选择多个文件时：优先按 *_questions.csv 认映射文件；否则把较小的文件当映射。
export function splitSurveyFiles<T extends { name: string; size: number }>(files: T[]): { data: T | null; mapping: T | null; extra: T[] } {
  if (files.length === 0) return { data: null, mapping: null, extra: [] };
  if (files.length === 1) return { data: files[0], mapping: null, extra: [] };
  const named = files.find((f) => /(?:^|[_-])questions?\.csv$/i.test(f.name));
  const sorted = [...files].sort((a, b) => b.size - a.size);
  const mapping = named ?? (files.length === 2 ? sorted[1] : null);
  const data = sorted.find((f) => f !== mapping) ?? null;
  const extra = files.filter((f) => f !== data && f !== mapping);
  return { data, mapping, extra };
}
