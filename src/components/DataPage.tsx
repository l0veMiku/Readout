import { useEffect, useMemo, useState } from 'react';
import type { Dataset, MissingCandidate, Question, QuestionType } from '../types.ts';
import { QUESTION_TYPES, TYPE_LABELS } from '../types.ts';
import { suggestSchema } from '../lib/schemaReview.ts';
import { applySemanticConfig, exportSemanticConfig, parseLabelRows, parseSemanticConfig } from '../lib/semanticsConfig.ts';
import { downloadText, safeFileName } from '../lib/reportFile.ts';

const DATA_PAGE_SIZE = 50;

type RowFilter = 'all' | 'pending' | 'changed';
type DataTab = 'columns' | 'groups';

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

function questionStatus(q: Question, suggestion: boolean, missing: boolean) {
  if (missing) return { kind: 'pending', label: '待确认缺失码' };
  if (suggestion) return { kind: 'pending', label: '有题型建议' };
  if (q.schema?.source === 'user') return { kind: 'changed', label: '已改题型' };
  if (q.missingCodes?.length || q.valueLabels?.length || q.reversed) return { kind: 'changed', label: '已定义' };
  return { kind: 'auto', label: '自动' };
}

export function DataPage({
  dataset,
  rows,
  onChangeType,
  onToggle,
  onToggleReverse,
  onMergeQuestions,
  onSplitGroup,
  onApplyMissing,
  onChangeMissing,
  onChangeLabels,
  onRenameGroup,
  onChangeMultiSeparator,
  onMoveGroupMember,
  onReplaceDataset,
  onApplyBulkLabels,
}: DataPageProps) {
  const [tab, setTab] = useState<DataTab>('columns');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<RowFilter>('all');
  const [page, setPage] = useState(0);
  const [mergeSelected, setMergeSelected] = useState<Set<string>>(() => new Set());
  const [mergeTitle, setMergeTitle] = useState('');
  const [bulkLabels, setBulkLabels] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set(dataset.missingCandidates?.map((c) => c.id) ?? []));

  const schemaKey = dataset.questions.map((q) => `${q.id}\t${q.rawTitle}\t${q.type}\t${q.groupId ?? ''}\t${q.included}\t${(q.missingCodes ?? []).join(',')}`).join('\n');
  const suggestions = useMemo(() => suggestSchema(dataset, rows), [schemaKey, rows]);
  const groupSuggestions = suggestions.filter((s) => s.kind === 'group');
  const typeSuggestions = new Map(suggestions.filter((s) => s.kind === 'type').map((s) => [s.questionId, s]));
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
  const isPending = (q: Question) => missingByQuestion.has(q.id) || typeSuggestions.has(q.id);
  const isChanged = (q: Question) =>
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

  const active = dataset.questions.find((q) => q.id === activeId) ?? null;
  const mergeQuestions = dataset.questions.filter((q) => mergeSelected.has(q.id));
  const firstMerge = mergeQuestions[0];
  const toggleMerge = (id: string) =>
    setMergeSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const open = (id: string) => {
    setActiveId(id);
    setTab('columns');
  };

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
          <details className="data-more">
            <summary className="btn ghost">更多</summary>
            <div className="data-more-menu">
              <button
                type="button"
                onClick={() => {
                  const config = exportSemanticConfig(dataset);
                  downloadText(`${safeFileName(dataset.fileName.replace(/\.[^.]+$/, ''))}-语义.json`, JSON.stringify(config, null, 2), 'application/json');
                }}
              >
                导出语义
              </button>
              <label>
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
            </div>
          </details>
          <button type="button" className="btn ghost" onClick={() => (location.hash = '#/workspace')}>
            返回工作台
          </button>
        </div>
      </header>

      <p className="hint">
        自动推断只负责建议。先在列页看整体结构，再点一列打开右侧语义检查器；题组相关操作在「题组」页。
      </p>
      <p className="hint data-sample-note">
        「原始列 / 样例」只显示每列最多 6 个不同值，长文本会截断；这不是全部答卷，也不展示完整原始表。
      </p>
      {notice && <p className="alert">{notice}</p>}

      <div className="data-tabs" role="tablist" aria-label="数据视图">
        <button type="button" role="tab" aria-selected={tab === 'columns'} className={tab === 'columns' ? 'active' : ''} onClick={() => setTab('columns')}>
          列 · {dataset.questions.length}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'groups'} className={tab === 'groups' ? 'active' : ''} onClick={() => setTab('groups')}>
          题组 · {dataset.groups.length}
        </button>
      </div>

      {tab === 'columns' && (
        <>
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
                      <p className="structure-evidence">候选码：{candidate.codes.join(' / ')} · {candidate.evidence.join(' · ')}</p>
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

          <div className="data-toolbar">
            <input className="data-search" aria-label="搜索列" placeholder="搜索列名…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <select aria-label="筛选列" value={filter} onChange={(e) => setFilter(e.target.value as RowFilter)}>
              <option value="all">全部列</option>
              <option value="pending">待确认</option>
              <option value="changed">已调整</option>
            </select>
            <span className="data-range">
              显示 {filteredQuestions.length === 0 ? 0 : safePage * DATA_PAGE_SIZE + 1}–{Math.min((safePage + 1) * DATA_PAGE_SIZE, filteredQuestions.length)} / {filteredQuestions.length} 列
            </span>
            <div className="data-pager">
              <button type="button" className="btn small ghost" disabled={safePage === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>上一页</button>
              <span>{safePage + 1} / {pageCount}</span>
              <button type="button" className="btn small ghost" disabled={safePage >= pageCount - 1} onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}>下一页</button>
            </div>
          </div>

          <div className={`data-layout${active ? ' has-inspector' : ''}`}>
            <section className="card data-table-card">
              <div className="table-scroll">
                <table className="dist data-table">
                  <thead>
                    <tr>
                      <th>选</th>
                      <th>纳入</th>
                      <th>原始列 / 样例</th>
                      <th>语义摘要</th>
                      <th>状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageQuestions.map((q) => {
                      const suggestion = typeSuggestions.get(q.id);
                      const missing = missingByQuestion.get(q.id);
                      const group = groupTitle(q.groupId);
                      const status = questionStatus(q, !!suggestion, !!missing);
                      return (
                        <tr
                          key={q.id}
                          className={`${!q.included ? 'is-excluded' : ''}${activeId === q.id ? ' is-active' : ''}`}
                          tabIndex={0}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('input, select, button, label')) return;
                            open(q.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              open(q.id);
                            }
                          }}
                        >
                          <td>
                            <input type="checkbox" checked={mergeSelected.has(q.id)} aria-label={`选择 ${q.rawTitle}`} disabled={q.type === 'meta'} onChange={() => toggleMerge(q.id)} />
                          </td>
                          <td>
                            <input type="checkbox" checked={q.included} aria-label={`纳入 ${q.rawTitle}`} onChange={() => onToggle(q.id)} />
                          </td>
                          <td>
                            <b>{q.rawTitle}</b>
                            <div className="data-samples">{(sampleMap.get(q.id) ?? []).map((v) => <span key={v}>{v}</span>)}</div>
                          </td>
                          <td>
                            <div className="data-semantic-summary">
                              <b>{TYPE_LABELS[q.type]}</b>
                              {group && <span>题组 · {group}</span>}
                              {!!q.missingCodes?.length && <span>缺失码 {q.missingCodes.join('/')}</span>}
                              {!!q.valueLabels?.length && <span>有值标签</span>}
                              {q.reversed && <span>反向</span>}
                            </div>
                            {q.inferredType && q.inferredType !== q.type && <span className="data-inferred">自动：{TYPE_LABELS[q.inferredType]}</span>}
                          </td>
                          <td>
                            <span className={`data-status data-status-${status.kind}`}>{status.label}</span>
                            <button type="button" className="link data-open-column" onClick={() => open(q.id)}>编辑</button>
                          </td>
                        </tr>
                      );
                    })}
                    {pageQuestions.length === 0 && (
                      <tr>
                        <td colSpan={5} className="data-empty">没有匹配的列。</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {active && (
              <aside className="card data-inspector" aria-label="列语义检查器">
                <header>
                  <p className="data-kicker">Column semantics</p>
                  <h2>{active.rawTitle}</h2>
                  <button type="button" className="icon-btn" aria-label="关闭语义检查器" onClick={() => setActiveId(null)}>×</button>
                </header>
                <div className="data-samples data-inspector-samples">
                  {(sampleMap.get(active.id) ?? []).map((v) => <span key={v}>{v}</span>)}
                </div>
                <div className="data-inspector-fields">
                  <label>
                    <span>题型</span>
                    <select aria-label={`${active.rawTitle} 的题型`} value={active.type} onChange={(e) => onChangeType(active.id, e.target.value as QuestionType)}>
                      {QUESTION_TYPES.map((type) => <option key={type} value={type}>{TYPE_LABELS[type]}</option>)}
                    </select>
                  </label>
                  <label className="data-check">
                    <input type="checkbox" aria-label={`纳入 ${active.rawTitle}`} checked={active.included} onChange={() => onToggle(active.id)} />
                    <span>纳入分析</span>
                  </label>
                  <label>
                    <span>缺失码</span>
                    <input
                      aria-label={`${active.rawTitle} 的缺失码`}
                      value={(active.missingCodes ?? []).join(', ')}
                      placeholder={missingByQuestion.get(active.id)?.join(' / ') ?? '如 0, -1'}
                      onChange={(e) => onChangeMissing(active.id, e.target.value.split(/[,，\s]+/).filter(Boolean))}
                    />
                  </label>
                  {(active.type === 'single' || active.type === 'multi' || active.type === 'scale') && (
                    <label>
                      <span>值标签 / 顺序</span>
                      <input
                        aria-label={`${active.rawTitle} 的值标签`}
                        value={(active.valueLabels ?? []).map((x) => `${x.value}=${x.label}`).join('; ')}
                        placeholder={active.type === 'scale' ? '如 1=低; 5=高' : '如 1=男; 2=女'}
                        onChange={(e) => onChangeLabels(active.id, parseLabels(e.target.value))}
                      />
                    </label>
                  )}
                  {active.type === 'multi' && (
                    <label>
                      <span>多选分隔符</span>
                      <input
                        aria-label={`${active.rawTitle} 的多选分隔符`}
                        value={active.multiSeparator ?? ''}
                        placeholder="自动 ; | ┋"
                        onChange={(e) => onChangeMultiSeparator(active.id, e.target.value)}
                      />
                    </label>
                  )}
                  {active.type === 'scale' && (
                    <label className="data-check">
                      <input type="checkbox" aria-label={`${active.rawTitle} 反向计分`} checked={!!active.reversed} onChange={() => onToggleReverse(active.id)} />
                      <span>反向计分</span>
                    </label>
                  )}
                  {active.groupId && (
                    <div className="data-inspector-group">
                      <span>题组</span>
                      <b>{groupTitle(active.groupId)}</b>
                      <button type="button" className="link" onClick={() => onSplitGroup(active.groupId!)}>拆分</button>
                    </div>
                  )}
                </div>
                <p className="hint data-inspector-note">修改会立即进入分析投影；原始值不会被覆盖。</p>
              </aside>
            )}
          </div>

          <details className="card data-suggestions data-bulk-card">
            <summary>批量导入值标签</summary>
            <p className="hint">每行一个映射，使用制表符或逗号分隔：`列名 原值 标签`。</p>
            <textarea
              className="data-bulk-labels"
              value={bulkLabels}
              onChange={(e) => setBulkLabels(e.target.value)}
              placeholder={'Q1\t1\t男\nQ1\t2\t女'}
              aria-label="批量值标签"
            />
            <div className="data-bulk-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  const rowsIn = parseLabelRows(bulkLabels);
                  const byTitle = new Map(dataset.questions.map((q) => [q.rawTitle, q.id]));
                  const updates: Record<string, { value: string; label: string }[]> = {};
                  for (const row of rowsIn) {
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
        </>
      )}

      {tab === 'groups' && (
        <section className="data-groups">
          <div className="data-groups-head">
            <div>
              <p className="data-kicker">Groups</p>
              <h2>题组</h2>
            </div>
            <span className="data-range">已选 {mergeSelected.size} 列</span>
          </div>

          {mergeSelected.size > 0 && (
            <section className="card data-merge-card">
              <h3>合并为题组</h3>
              <p className="hint">从列页勾选的列会在这里合并；至少需要两列。</p>
              <div className="data-merge-controls">
                <input aria-label="新题组名" value={mergeTitle} onChange={(e) => setMergeTitle(e.target.value)} placeholder={firstMerge?.title ?? '题组名称'} />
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
                  合并 {mergeSelected.size} 列
                </button>
                <button type="button" className="btn ghost" onClick={() => setMergeSelected(new Set())}>清空选择</button>
              </div>
            </section>
          )}

          {groupSuggestions.length > 0 && (
            <section className="card data-suggestions">
              <h2>建议题组</h2>
              {groupSuggestions.map((s) => (
                <div key={s.id} className="structure-suggestion">
                  <div>
                    <div className="structure-suggest-head">
                      <b className="structure-suggest-title">{s.title}</b>
                      <span className="structure-confidence">{s.confidence === 'high' ? '高置信' : '需核对'}</span>
                    </div>
                    <p className="structure-evidence">{s.evidence.join(' · ')}</p>
                  </div>
                  <button type="button" className="btn small ghost" onClick={() => onMergeQuestions(s.questionIds, s.title)}>创建题组</button>
                </div>
              ))}
            </section>
          )}

          {dataset.groups.length === 0 ? (
            <p className="hint">还没有题组。回列页勾选两列以上，再回到这里合并。</p>
          ) : (
            <div className="data-group-list">
              {dataset.groups.map((group) => (
                <section key={group.id} className="card data-group-card">
                  <header className="data-group-order-head">
                    <input className="data-group-input" aria-label={`${group.title} 的名称`} value={group.title} onChange={(e) => onRenameGroup(group.id, e.target.value)} />
                    <span>{group.questionIds.length} 个子项</span>
                    <button type="button" className="link" onClick={() => onSplitGroup(group.id)}>拆分</button>
                  </header>
                  <ol className="data-group-order-list">
                    {group.questionIds.map((id, i) => {
                      const q = dataset.questions.find((x) => x.id === id);
                      if (!q) return null;
                      return (
                        <li key={id}>
                          <span className="data-group-order-index">{String(i + 1).padStart(2, '0')}</span>
                          <button type="button" className="data-group-order-name" onClick={() => open(q.id)}>{q.subTitle ?? q.title}</button>
                          <span className="data-move-controls">
                            <button type="button" className="data-move" disabled={i === 0} onClick={() => onMoveGroupMember(group.id, id, -1)} aria-label={`上移 ${q.rawTitle}`} title="上移">↑</button>
                            <button type="button" className="data-move" disabled={i === group.questionIds.length - 1} onClick={() => onMoveGroupMember(group.id, id, 1)} aria-label={`下移 ${q.rawTitle}`} title="下移">↓</button>
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
