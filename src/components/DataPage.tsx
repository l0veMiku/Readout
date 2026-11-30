import { useEffect, useMemo, useState } from 'react';
import type { Dataset, MissingCandidate, QuestionType } from '../types.ts';
import { QUESTION_TYPES, TYPE_LABELS } from '../types.ts';
import { suggestSchema } from '../lib/schemaReview.ts';
import { applySemanticConfig, exportSemanticConfig, parseLabelRows, parseSemanticConfig } from '../lib/semanticsConfig.ts';
import { downloadText, safeFileName } from '../lib/reportFile.ts';

const DATA_PAGE_SIZE = 50;

type RowFilter = 'all' | 'pending' | 'changed';

interface DataPageProps {
  dataset: Dataset;
  rows: Record<string, string>[];
  onChangeType: (id: string, type: QuestionType) => void;
  onToggle: (id: string) => void;
  onToggleReverse: (id: string) => void;
  onMergeQuestions: (ids: string[], title: string) => void;
  onSplitGroup: (groupId: string) => void;
  onApplyMissing: (candidates: MissingCandidate[]) => void;
  onChangeMissing: (id: string, codes: string[]) => void;
  onChangeLabels: (id: string, labels: { value: string; label: string }[]) => void;
  onChangeMultiSeparator: (id: string, separator: string) => void;
  onRenameGroup: (groupId: string, title: string) => void;
  onMoveGroupMember: (groupId: string, questionId: string, delta: -1 | 1) => void;
  onReplaceDataset: (dataset: Dataset) => void;
  onApplyBulkLabels: (updates: Record<string, { value: string; label: string }[]>) => void;
}

function parseLabels(raw: string): { value: string; label: string }[] {
  return raw
    .split(/[;；\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .flatMap((part) => {
      const at = part.indexOf('=');
      if (at < 1) return [];
      const value = part.slice(0, at).trim();
      const label = part.slice(at + 1).trim();
      return value && label ? [{ value, label }] : [];
    });
}

function samples(dataset: Dataset, id: string) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of dataset.rawRows ?? dataset.rows) {
    const value = (row[id] ?? '').trim();
    if (value === '' || seen.has(value)) continue;
    seen.add(value);
    out.push(value.length > 28 ? `${value.slice(0, 25)}…` : value);
    if (out.length >= 6) break;
  }
  return out;
}

export function DataPage({ dataset, rows, onChangeType, onToggle, onToggleReverse, onMergeQuestions, onSplitGroup, onApplyMissing, onChangeMissing, onChangeLabels, onRenameGroup, onChangeMultiSeparator, onMoveGroupMember, onReplaceDataset, onApplyBulkLabels }: DataPageProps) {
  const schemaKey = dataset.questions.map((q) => `${q.id}\t${q.rawTitle}\t${q.type}\t${q.groupId ?? ''}\t${q.included}\t${(q.missingCodes ?? []).join(',')}`).join('\n');
  const suggestions = useMemo(() => suggestSchema(dataset, rows), [schemaKey, rows]);
  const groups = suggestions.filter((s) => s.kind === 'group');
  const typeSuggestions = new Map(suggestions.filter((s) => s.kind === 'type').map((s) => [s.questionId, s]));
  const [selected, setSelected] = useState<Set<string>>(() => new Set(dataset.missingCandidates?.map((c) => c.id) ?? []));
  const [mergeSelected, setMergeSelected] = useState<Set<string>>(() => new Set());
  const [mergeTitle, setMergeTitle] = useState('');
  const [bulkLabels, setBulkLabels] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RowFilter>('all');
  const [page, setPage] = useState(0);
  const candidateKey = (dataset.missingCandidates ?? []).map((c) => c.id).join('|');

  useEffect(() => {
    setSelected(new Set(dataset.missingCandidates?.map((c) => c.id) ?? []));
  }, [candidateKey]);

  const missingByQuestion = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of dataset.missingCandidates ?? []) for (const id of c.questionIds) map.set(id, c.codes);
    return map;
  }, [dataset.missingCandidates]);

  const groupTitle = (groupId: string | undefined) => (groupId ? dataset.groups.find((g) => g.id === groupId)?.title ?? groupId : '');
  const questionIdsKey = dataset.questions.map((q) => q.id).join('\u0000');
  const isPending = (q: DataPageProps['dataset']['questions'][number]) => missingByQuestion.has(q.id) || typeSuggestions.has(q.id);
  const isChanged = (q: DataPageProps['dataset']['questions'][number]) =>
    q.schema?.source === 'user' || !!q.missingCodes?.length || !!q.valueLabels?.length || !!q.reversed || !!q.groupId || !q.included || (!!q.inferredType && q.inferredType !== q.type);
  const filteredQuestions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return dataset.questions.filter((q) => {
      if (filter === 'pending' && !isPending(q)) return false;
      if (filter === 'changed' && !isChanged(q)) return false;
      return !needle || `${q.title} ${q.rawTitle}`.toLowerCase().includes(needle);
    });
  }, [dataset.questions, query, filter, missingByQuestion, typeSuggestions]);
  const pageCount = Math.max(1, Math.ceil(filteredQuestions.length / DATA_PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageQuestions = filteredQuestions.slice(safePage * DATA_PAGE_SIZE, (safePage + 1) * DATA_PAGE_SIZE);
  const pageKey = pageQuestions.map((q) => q.id).join('\u0000');
  const sampleMap = useMemo(() => new Map(pageQuestions.map((q) => [q.id, samples(dataset, q.id)])), [dataset.rawRows, dataset.rows, pageKey]);
  useEffect(() => {
    setPage(0);
  }, [query, filter, questionIdsKey]);
  const mergeQuestions = dataset.questions.filter((q) => mergeSelected.has(q.id));
  const firstMerge = mergeQuestions[0];
  const toggleMerge = (id: string) =>
    setMergeSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <main className="data-page">
      <header className="data-head">
        <div>
          <p className="data-kicker">Data dictionary · 变量语义</p>
          <h1>数据语义</h1>
          <p className="work-meta">
            {dataset.fileName} · {dataset.rows.length} 行 × {dataset.questions.length} 列 · 改动只影响分析，不改原始文件
          </p>
          <div className="data-kpis">
            <span><b>{dataset.questions.length}</b> 列</span>
            <span><b>{dataset.questions.filter(isPending).length}</b> 待确认</span>
            <span><b>{dataset.questions.filter(isChanged).length}</b> 已调整</span>
            <span><b>{dataset.groups.length}</b> 题组</span>
          </div>
        </div>
        <div className="data-head-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              const config = exportSemanticConfig(dataset);
              downloadText(`${safeFileName(dataset.fileName.replace(/\.[^.]+$/, ''))}-语义.json`, JSON.stringify(config, null, 2), 'application/json');
            }}
          >
            导出语义
          </button>
          <label className="btn ghost">
            导入语义
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  const result = applySemanticConfig(dataset, parseSemanticConfig(await file.text()));
                  onReplaceDataset(result.dataset);
                  setNotice(`已应用 ${result.applied} 列语义${result.skipped ? `，另有 ${result.skipped} 列未匹配` : ''}。`);
                } catch (err) {
                  setNotice(err instanceof Error ? err.message : '语义文件读取失败');
                }
              }}
            />
          </label>
          <button type="button" className="btn ghost" onClick={() => (location.hash = '#/workspace')}>
            返回工作台
          </button>
        </div>
      </header>

      <p className="hint">
        自动推断只负责建议。这里可以逐列改题型、纳入状态、缺失码、值标签、多选分隔符、题组和反向计分；改完直接回到工作台看结果。
      </p>
      <p className="hint data-sample-note">
        「原始列 / 样例」只显示每列最多 6 个不同值，长文本会截断；这不是全部答卷，也不展示完整原始表。完整分布和统计请回工作台查看。
      </p>
      {notice && <p className="alert">{notice}</p>}

      {(dataset.missingCandidates ?? []).length > 0 && (
        <section className="card data-suggestions">
          <h2>疑似未答码</h2>
          <p className="hint">确认后只清空下列列中的指定码；不确认则保持原值。可以只选其中几组。</p>
          {(dataset.missingCandidates ?? []).map((candidate) => {
            const first = candidate.questionIds[0];
            const last = candidate.questionIds[candidate.questionIds.length - 1];
            return (
              <label key={candidate.id} className="structure-suggestion data-candidate">
                <input
                  type="checkbox"
                  checked={selected.has(candidate.id)}
                  onChange={() =>
                    setSelected((prev) => {
                      const next = new Set(prev);
                      if (next.has(candidate.id)) next.delete(candidate.id);
                      else next.add(candidate.id);
                      return next;
                    })
                  }
                />
                <div>
                  <div className="structure-suggest-head">
                    <b className="structure-suggest-title">{first}–{last}</b>
                    <span className="structure-confidence">{candidate.questionIds.length} 列</span>
                  </div>
                  <p className="structure-evidence">
                    候选码：{candidate.codes.join(' / ')} · {candidate.evidence.join(' · ')}
                  </p>
                </div>
              </label>
            );
          })}
          <div className="data-actions">
            <button
              type="button"
              className="btn primary"
              disabled={selected.size === 0}
              onClick={() => onApplyMissing((dataset.missingCandidates ?? []).filter((c) => selected.has(c.id)))}
            >
              按选中项处理
            </button>
          </div>
        </section>
      )}

      {groups.length > 0 && (
        <section className="card data-suggestions">
          <h2>建议题组</h2>
          {groups.map((s) => (
            <div key={s.id} className="structure-suggestion">
              <div>
                <div className="structure-suggest-head">
                  <b className="structure-suggest-title">{s.title}</b>
                  <span className="structure-confidence">{s.confidence === 'high' ? '高置信' : '需核对'}</span>
                </div>
                <p className="structure-evidence">{s.evidence.join(' · ')}</p>
              </div>
              <button type="button" className="btn small ghost" onClick={() => onMergeQuestions(s.questionIds, s.title)}>
                创建题组
              </button>
            </div>
          ))}
        </section>
      )}

      {mergeSelected.size > 0 && (
        <section className="card data-suggestions data-merge-bar">
          <h2>合并为题组</h2>
          <p className="hint">已选 {mergeSelected.size} 列。至少选择两列；合并后原题组成员会移到新题组。</p>
          <div className="data-merge-controls">
            <input
              aria-label="新题组名"
              value={mergeTitle}
              onChange={(e) => setMergeTitle(e.target.value)}
              placeholder={firstMerge?.title ?? '题组名称'}
            />
            <button
              type="button"
              className="btn primary"
              disabled={mergeSelected.size < 2}
              onClick={() => {
                if (mergeSelected.size < 2) return;
                onMergeQuestions([...mergeSelected], mergeTitle.trim() || firstMerge?.title || '题组');
                setMergeSelected(new Set());
                setMergeTitle('');
              }}
            >
              合并 {mergeSelected.size} 列为题组
            </button>
            <button type="button" className="btn ghost" onClick={() => setMergeSelected(new Set())}>
              清空选择
            </button>
          </div>
        </section>
      )}

      {dataset.groups.length > 0 && (
        <details className="card data-suggestions data-group-order-card">
          <summary>题组内顺序</summary>
          <p className="hint">只调整题组子项的显示顺序，不改原始数据、计分或 α。</p>
          {dataset.groups.map((group) => (
            <div key={group.id} className="data-group-order">
              <div className="data-group-order-head">
                <b>{group.title}</b>
                <span>{group.questionIds.length} 个子项</span>
              </div>
              <ol>
                {group.questionIds.map((id, i) => {
                  const q = dataset.questions.find((x) => x.id === id);
                  if (!q) return null;
                  return (
                    <li key={id}>
                      <span className="data-group-order-index">{String(i + 1).padStart(2, '0')}</span>
                      <span className="data-group-order-name">{q.subTitle ?? q.title}</span>
                      <span className="data-move-controls">
                        <button
                          type="button"
                          className="data-move"
                          disabled={i === 0}
                          onClick={() => onMoveGroupMember(group.id, id, -1)}
                          aria-label={`上移 ${q.rawTitle}`}
                          title="上移"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="data-move"
                          disabled={i === group.questionIds.length - 1}
                          onClick={() => onMoveGroupMember(group.id, id, 1)}
                          aria-label={`下移 ${q.rawTitle}`}
                          title="下移"
                        >
                          ↓
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </details>
      )}

      <details className="card data-suggestions">
        <summary>批量导入值标签</summary>
        <p className="hint">每行一个映射，使用制表符或逗号分隔：`列名 原值 标签`。只应用到能匹配的列。</p>
        <textarea
          className="data-bulk-labels"
          value={bulkLabels}
          onChange={(e) => setBulkLabels(e.target.value)}
          placeholder={'Q1	1	男\nQ1	2	女'}
          aria-label="批量值标签"
        />
        <div className="data-actions">
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              const rows = parseLabelRows(bulkLabels);
              const byTitle = new Map(dataset.questions.map((q) => [q.rawTitle, q.id]));
              const updates: Record<string, { value: string; label: string }[]> = {};
              for (const row of rows) {
                const id = byTitle.get(row.column);
                if (!id) continue;
                const list = updates[id] ?? [];
                const existing = list.findIndex((x) => x.value === row.value);
                if (existing >= 0) list[existing] = { value: row.value, label: row.label };
                else list.push({ value: row.value, label: row.label });
                updates[id] = list;
              }
              if (Object.keys(updates).length === 0) {
                setNotice('没有匹配到列；请检查第一列是否与原始列名一致。');
                return;
              }
              onApplyBulkLabels(updates);
              setBulkLabels('');
              setNotice(`已更新 ${Object.keys(updates).length} 列的值标签。`);
            }}
          >
            应用值标签
          </button>
        </div>
      </details>

      <div className="data-toolbar">
        <input
          className="data-search"
          aria-label="搜索列"
          placeholder="搜索列名…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="筛选列" value={filter} onChange={(e) => setFilter(e.target.value as RowFilter)}>
          <option value="all">全部列</option>
          <option value="pending">待确认</option>
          <option value="changed">已修改</option>
        </select>
        <span className="data-range">
          显示 {filteredQuestions.length === 0 ? 0 : safePage * DATA_PAGE_SIZE + 1}–{Math.min((safePage + 1) * DATA_PAGE_SIZE, filteredQuestions.length)} / {filteredQuestions.length} 列
        </span>
        <div className="data-pager">
          <button type="button" className="btn small ghost" disabled={safePage === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
            上一页
          </button>
          <span>{safePage + 1} / {pageCount}</span>
          <button type="button" className="btn small ghost" disabled={safePage >= pageCount - 1} onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}>
            下一页
          </button>
        </div>
      </div>

      <section className="card data-table-card">
        <div className="table-scroll">
          <table className="dist data-table">
            <thead>
              <tr>
                <th>选</th>
                <th>纳入</th>
                <th>原始列 / 样例</th>
                <th>当前语义</th>
                <th>缺失码</th>
                <th>值标签 / 顺序</th>
                <th>题组</th>
                <th>反向</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {pageQuestions.map((q) => {
                const suggestion = typeSuggestions.get(q.id);
                const missing = missingByQuestion.get(q.id);
                const group = groupTitle(q.groupId);
                const status = missing
                  ? { kind: 'pending', label: '待确认缺失码' }
                  : suggestion
                    ? { kind: 'pending', label: '有题型建议' }
                    : q.schema?.source === 'user'
                      ? { kind: 'changed', label: '已改题型' }
                      : q.missingCodes?.length || q.valueLabels?.length || q.reversed
                        ? { kind: 'changed', label: '已定义' }
                        : { kind: 'auto', label: '自动' };
                return (
                  <tr key={q.id} className={!q.included ? 'is-excluded' : ''}>
                    <td>
                      <input
                        type="checkbox"
                        checked={mergeSelected.has(q.id)}
                        aria-label={`选择 ${q.rawTitle}`}
                        disabled={q.type === 'meta'}
                        onChange={() => toggleMerge(q.id)}
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={q.included}
                        aria-label={`纳入 ${q.rawTitle}`}
                        onChange={() => onToggle(q.id)}
                      />
                    </td>
                    <td>
                      <b>{q.rawTitle}</b>
                      <div className="data-samples">{(sampleMap.get(q.id) ?? []).map((v) => <span key={v}>{v}</span>)}</div>
                    </td>
                    <td>
                      <select
                        aria-label={`${q.rawTitle} 的语义`}
                        value={q.type}
                        onChange={(e) => onChangeType(q.id, e.target.value as QuestionType)}
                      >
                        {QUESTION_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {TYPE_LABELS[type]}
                          </option>
                        ))}
                      </select>
                      {q.inferredType && q.inferredType !== q.type && (
                        <span className="data-inferred">自动：{TYPE_LABELS[q.inferredType]}</span>
                      )}
                      {suggestion && suggestion.kind === 'type' && suggestion.to !== q.type && (
                        <button type="button" className="link data-inline-action" onClick={() => onChangeType(q.id, suggestion.to)}>
                          建议改为{TYPE_LABELS[suggestion.to]}
                        </button>
                      )}
                      {q.type === 'multi' && (
                        <label className="data-inline-action">
                          多选分隔
                          <input
                            className="data-multi-input"
                            aria-label={`${q.rawTitle} 的多选分隔符`}
                            value={q.multiSeparator ?? ''}
                            placeholder="自动 ; | ┋"
                            onChange={(e) => onChangeMultiSeparator(q.id, e.target.value)}
                          />
                        </label>
                      )}
                    </td>
                    <td>
                      <input
                        className="data-missing-input"
                        aria-label={`${q.rawTitle} 的缺失码`}
                        value={(q.missingCodes ?? []).join(', ')}
                        placeholder={missing ? `候选：${missing.join(' / ')}` : '—'}
                        onChange={(e) => onChangeMissing(q.id, e.target.value.split(/[,，\s]+/).filter(Boolean))}
                      />
                    </td>
                    <td>
                      {q.type === 'single' || q.type === 'multi' || q.type === 'scale' ? (
                        <input
                          className="data-labels-input"
                          aria-label={`${q.rawTitle} 的值标签`}
                          value={(q.valueLabels ?? []).map((x) => `${x.value}=${x.label}`).join('; ')}
                          placeholder={q.type === 'scale' ? '如 1=低; 5=高' : '如 1=男; 2=女'}
                          onChange={(e) => onChangeLabels(q.id, parseLabels(e.target.value))}
                        />
                      ) : (
                        <span className="data-na">—</span>
                      )}
                    </td>
                    <td>
                      {group ? (
                        <span className="data-group-cell">
                          <input
                            className="data-group-input"
                            aria-label={`${group} 的名称`}
                            value={group}
                            onChange={(e) => onRenameGroup(q.groupId!, e.target.value)}
                          />
                          <button type="button" className="link" onClick={() => onSplitGroup(q.groupId!)}>
                            拆分
                          </button>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {q.type === 'scale' ? (
                        <input
                          type="checkbox"
                          checked={!!q.reversed}
                          aria-label={`${q.rawTitle} 反向计分`}
                          onChange={() => onToggleReverse(q.id)}
                        />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span className={`data-status data-status-${status.kind}`}>{status.label}</span>
                    </td>
                  </tr>
                );
              })}
              {pageQuestions.length === 0 && (
                <tr>
                  <td colSpan={9} className="data-empty">没有匹配的列。</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
