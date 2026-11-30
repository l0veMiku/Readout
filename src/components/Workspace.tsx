import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import type { AIResult, Dataset, Question, QuestionType, ScoreForm } from '../types.ts';
import { TYPE_LABELS } from '../types.ts';
import { computeStat, validRowCount } from '../lib/stats.ts';
import type { Stat } from '../lib/stats.ts';
import type { Reliability } from '../lib/reliability.ts';
import type { CleaningSummary } from '../lib/cleaning.ts';
import { scoreNote } from '../lib/scores.ts';
import type { ScoreState } from '../lib/scores.ts';
import type { ScoreMissing } from '../types.ts';
import { includedItems } from '../lib/groups.ts';
import { SCORE_FORM_LABELS } from '../lib/scores.ts';
import type { ReliabilityExtras } from '../lib/reliabilityExtras.ts';
import { FileDrop } from './Home.tsx';
import { GroupCard, OpenText, QuestionCard } from './QuestionView.tsx';
import { Modal } from './Modal.tsx';

interface WorkspaceProps {
  dataset: Dataset;
  stats: Record<string, Stat>;
  findings: string[];
  title: string;
  onTitle: (title: string) => void;
  onChangeType: (id: string, type: QuestionType) => void;
  onToggle: (id: string) => void;
  onMergeQuestions: (ids: string[], title: string) => void;
  onSplitGroup: (id: string) => void;
  onLoad: (file: File) => Promise<void>;
  onLoadMany?: (files: File[]) => Promise<void>;
  onApplySchemaSuggestions: (ids: string[]) => void;
  onConfirmSchemas: (ids: string[]) => void;
  onToggleUnfinished: (value: boolean) => void;
  onDemo: () => Promise<void>;
  aiResults: Record<string, AIResult>;
  hasKey: boolean;
  onOpenSettings: () => void;
  onRun: (q: Question) => Promise<void>;
  reliabilities: Record<string, Reliability | null>;
  onToggleReversed: (id: string) => void;
  rows: Record<string, string>[];
  cleaning: CleaningSummary | null;
  onOpenCleaning: () => void;
  onQuestionMap: (file: File) => Promise<void>;
  scoreStates: ScoreState[];
  onScore: (groupId: string, missing: ScoreMissing | null) => void;
  // 专业模式：各题组的信度扩展，以及得分形式的选择。
  extras: Record<string, ReliabilityExtras | null>;
  onScoreForm: (groupId: string, form: ScoreForm) => void;
  scoreFormsEnabled: boolean;
  proDistribution: boolean;
  proMissingRate: boolean;
  jumpTo?: number | null;
  onJumpDone?: () => void;
}

export function Workspace({ dataset, stats, findings, title, onTitle, onChangeType, onToggle, onMergeQuestions, onSplitGroup, onLoad, onLoadMany, onApplySchemaSuggestions, onConfirmSchemas, onToggleUnfinished, onDemo, aiResults, hasKey, onOpenSettings, onRun, reliabilities, extras, onToggleReversed, rows, cleaning, onOpenCleaning, onQuestionMap, scoreStates, onScore, onScoreForm, scoreFormsEnabled, proDistribution, proMissingRate, jumpTo, onJumpDone }: WorkspaceProps) {
  const [navOpen, setNavOpen] = useState(false);
  const [error, setError] = useState('');
  const [mergeFrom, setMergeFrom] = useState<Question | null>(null);
  const included = dataset.questions.filter((q) => q.included);
  const ignored = dataset.questions.filter((q) => !q.included);
  const uncertain = included.filter((q) => q.schema && q.schema.confidence !== 'high' && !q.schema.confirmed);
  const finishedQ = dataset.questions.find((q) => q.rawTitle.trim() === 'Finished');
  const unfinishedCount = finishedQ ? dataset.rows.filter((r) => (r[finishedQ.id] ?? '').trim() === '0').length : 0;
  const items = includedItems(dataset);
  const cardsRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const activeNavRef = useRef<HTMLButtonElement | null>(null);
  const [flashIndex, setFlashIndex] = useState<number | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const el = cardsRef.current;
    if (!el) return;
    const measure = () => {
      const next = el.getBoundingClientRect().top + window.scrollY;
      setScrollMargin((prev) => (prev === next ? prev : next));
    };
    measure();
    window.addEventListener('resize', measure);
    // 卡片上方的标题、关键发现和统计卡会因数据/题型变化而改变高度；
    // 观察这些兄弟节点，避免虚拟列表继续使用过期的 scrollMargin。
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    let node = el.previousElementSibling;
    while (node) {
      observer?.observe(node);
      node = node.previousElementSibling;
    }
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [items.length]);

  const virtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => 620,
    overscan: 4,
    scrollMargin,
  });


  useEffect(() => {
    let frame = 0;
    const syncActive = () => {
      const cards = cardsRef.current?.querySelectorAll<HTMLElement>('.virtual-card[data-index]');
      if (!cards?.length) return;
      let next = 0;
      for (const card of cards) {
        if (card.getBoundingClientRect().top <= 128) next = Number(card.dataset.index);
        else break;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) next = items.length - 1;
      setActiveIndex((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        syncActive();
      });
    };
    syncActive();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [items.length]);

  useEffect(() => {
    const btn = activeNavRef.current;
    const side = btn?.closest<HTMLElement>('.sidebar');
    if (!btn || !side) return;
    const top = btn.offsetTop - side.clientHeight / 2 + btn.offsetHeight / 2;
    side.scrollTo({ top: Math.max(0, top), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [activeIndex]);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const flash = (index: number) => {
    setFlashIndex(index);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashIndex(null), 1600);
  };

  const jump = (index: number) => {
    setNavOpen(false);
    setActiveIndex(index);
    virtualizer.scrollToIndex(index, { align: 'start', behavior: 'smooth' });
    flash(index);
  };

  useEffect(() => {
    if (jumpTo === null || jumpTo === undefined || scrollMargin === 0) return;
    const id = requestAnimationFrame(() => {
      jump(jumpTo);
      onJumpDone?.();
    });
    return () => cancelAnimationFrame(id);
    // jump is derived from the current virtualizer and stays stable for this navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpTo, scrollMargin]);
  const openQuestions = included.filter((q) => q.type === 'open');
  const openAnswers = openQuestions.reduce((s, q) => s + (stats[q.id]?.n ?? 0), 0);
  const aiDone = openQuestions.filter((q) => aiResults[q.id]).length;
  const groupCount = items.filter((item) => item.kind === 'group').length;
  const scoreCount = scoreStates.filter((s) => s.missing).length;

  return (
    <div className="workspace">
      <aside className={`sidebar${navOpen ? ' open' : ''}`}>
        <p className="side-label">题目目录<span className="side-count">{items.length}</span></p>
        <ol className="side-list">
          {items.map((item, i) =>
            item.kind === 'group' ? (
              <li key={item.group.id} className="side-group">
                <button ref={activeIndex === i ? activeNavRef : undefined} className={activeIndex === i ? 'active' : ''} aria-current={activeIndex === i ? 'location' : undefined} onClick={() => jump(i)}>
                  <span className="dot dot-group" />
                  <span className="side-title">{item.group.title}</span>
                  <span className="side-type">题组</span>
                </button>
                <ol className="side-sub">
                  {item.questions.map((q) => (
                    <li key={q.id}>
                      <button onClick={() => jump(i)}>
                        <span className="side-title">{q.subTitle ?? q.title}</span>
                        <span className="side-type">{TYPE_LABELS[q.type]}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </li>
            ) : (
              <li key={item.question.id}>
                <button ref={activeIndex === i ? activeNavRef : undefined} className={activeIndex === i ? 'active' : ''} aria-current={activeIndex === i ? 'location' : undefined} onClick={() => jump(i)}>
                  <span className={`dot dot-${item.question.type}`} />
                  <span className="side-title">{item.question.title}</span>
                  <span className="side-type">{TYPE_LABELS[item.question.type]}</span>
                </button>
              </li>
            ),
          )}
        </ol>
        {ignored.length > 0 && (
          <details className="side-ignored">
            <summary>未纳入分析的列 · {ignored.length}</summary>
            <ul>
              {ignored.map((q) => (
                <li key={q.id}>
                  <span>{q.title}</span>
                  <button className="link" onClick={() => onToggle(q.id)}>
                    恢复
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </aside>

      <main className="work-main">
        <header className="work-head">
          <button className="btn small nav-toggle" onClick={() => setNavOpen((v) => !v)}>
            题目目录
          </button>
          <input className="report-title" value={title} onChange={(e) => onTitle(e.target.value)} aria-label="报告标题" spellCheck={false} />
          <p className="work-meta">
            {dataset.rows.length} 份问卷 · {included.length} 道题纳入分析
            {groupCount > 0 ? `（${groupCount} 个题组${scoreCount > 0 ? `，${scoreCount} 个维度得分` : ''}）` : ''} · {validRowCount(dataset, rows)} 份有效
            {cleaning && cleaning.excluded > 0 ? `（已剔除 ${cleaning.excluded} 份）` : ''} · {dataset.fileName}
            {dataset.sheet ? ` · 工作表「${dataset.sheet}」` : ''}
            {dataset.skippedRows > 0 ? ` · 已跳过表头上方 ${dataset.skippedRows} 行` : ''}
            {dataset.format ? ` · 格式：${dataset.format.label}` : ''}
          </p>
          {uncertain.length > 0 && (
            <details className="schema-review">
              <summary>{uncertain.length} 列题型待确认</summary>
              <ul>
                {uncertain.map((q) => (
                  <li key={q.id}>
                    <span>{q.subTitle ?? q.title}</span>
                    <span className="schema-evidence">{q.schema?.evidence.join('；')}</span>
                    {q.schema?.suggested ? (
                      <button type="button" className="link" onClick={() => onChangeType(q.id, q.schema!.suggested!)}>
                        改为{TYPE_LABELS[q.schema.suggested]}
                      </button>
                    ) : (
                      <button type="button" className="link" onClick={() => onConfirmSchemas([q.id])}>
                        确认当前题型
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="schema-actions">
                <button type="button" className="btn small ghost" onClick={() => onApplySchemaSuggestions(uncertain.filter((q) => q.schema?.suggested).map((q) => q.id))} disabled={!uncertain.some((q) => q.schema?.suggested)}>
                  全部按建议应用
                </button>
                <button type="button" className="btn small ghost" onClick={() => onConfirmSchemas(uncertain.map((q) => q.id))}>
                  全部标记已确认
                </button>
              </div>
            </details>
          )}
          {dataset.format?.id === 'qualtrics' && unfinishedCount > 0 && (
            <label className="inline unfinished-toggle">
              <input type="checkbox" checked={!!dataset.excludeUnfinished} onChange={(e) => onToggleUnfinished(e.target.checked)} />
              排除 Finished=0（{unfinishedCount} 份）
            </label>
          )}
          <div className="work-actions">
            <FileDrop
              compact
              onLoad={onLoad}
              onLoadMany={onLoadMany}
              onError={(msg) => setError(msg)}
            />
            <button
              className="btn"
              onClick={() => {
                setError('');
                onDemo().catch((e) => setError(e instanceof Error ? e.message : '示例数据加载失败。'));
              }}
            >
              载入示例
            </button>
            <button className="btn" onClick={onOpenCleaning}>
              数据清洗{cleaning && cleaning.excluded + cleaning.flagged > 0 ? `（剔除 ${cleaning.excluded}${cleaning.flagged > 0 ? `，标记 ${cleaning.flagged}` : ''}）` : ''}
            </button>
            {dataset.format?.id === 'qualtrics' && (
              <label className="btn" title="上传 Qualtrics 的 *_questions.csv，用真实题干替换 Q1/Q5_1">
                题干映射
                <input
                  type="file"
                  accept=".csv,text/csv"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    onQuestionMap(f).catch((err) => setError(err instanceof Error ? err.message : '题干映射读取失败。'));
                  }}
                />
              </label>
            )}
          </div>
          {error && <p className="alert">{error}</p>}
        </header>

        <section className="card findings">
          <h2>关键发现</h2>
          {findings.length ? (
            <ol>
              {findings.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ol>
          ) : (
            <p className="empty">还没有可汇总的题目。把题型改成单选、量表或数值后，这里会自动生成结论。</p>
          )}
        </section>

        <section className="stat-cards">
          {[
            ['有效样本', String(validRowCount(dataset, rows)), cleaning && cleaning.excluded > 0 ? `回收 ${dataset.rows.length} 份，剔除 ${cleaning.excluded} 份` : `共 ${dataset.rows.length} 份`],
            ['纳入题目', String(included.length), `已忽略 ${ignored.length} 道${scoreCount > 0 ? ` · 含 ${scoreCount} 个维度得分` : ''}`],
            ['开放题回答', String(openAnswers), `${openQuestions.length} 道开放题`],
            ['AI 已归纳', String(aiDone), aiDone ? `共 ${openQuestions.length} 道开放题` : '需要配置模型'],
          ].map(([k, v, note]) => (
            <div className="stat-card" key={k}>
              <span>{k}</span>
              <b>{v}</b>
              <small>{note}</small>
            </div>
          ))}
        </section>

        <h2 className="section-label">逐题分析</h2>
        <div className="cards virtual-cards" ref={cardsRef} role="list" aria-label="逐题分析" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((virtual) => {
            const item = items[virtual.index];
            if (!item) return null;
            const i = virtual.index;
            return (
              <div
                key={item.kind === 'group' ? item.group.id : item.question.id}
                data-index={virtual.index}
                role="listitem"
                aria-setsize={items.length}
                aria-posinset={i + 1}
                ref={virtualizer.measureElement}
                className={`virtual-card${flashIndex === i ? ' card-flash' : ''}`}
                style={{ transform: `translateY(${virtual.start - scrollMargin}px)` }}
              >
            {item.kind === 'group' ? (
              <GroupCard
                key={item.group.id}
                index={i}
                group={item.group}
                questions={item.questions}
                stats={stats}
                reliability={reliabilities[item.group.id] ?? null}
                onToggleReversed={onToggleReversed}
                onChangeType={(type) => item.questions.forEach((q) => onChangeType(q.id, type))}
                onIgnore={() => onToggle(item.questions[0].id)}
                onSplit={() => onSplitGroup(item.group.id)}
                score={scoreStates.find((s) => s.group.id === item.group.id)}
                onScore={onScore}
                extras={extras[item.group.id] ?? null}
              />
            ) : (
              <QuestionCard
                key={item.question.id}
                index={i}
                question={item.question}
                stat={stats[item.question.id] ?? computeStat(item.question, rows)}
                locked={!!item.question.derived}
                onRemove={item.question.derived ? () => onScore(item.question.derived!.groupId, null) : undefined}
                note={item.question.derived ? scoreNote(item.question, dataset) : undefined}
                showDistribution={proDistribution}
                showMissingRate={proMissingRate}
                onChangeType={(type) => onChangeType(item.question.id, type)}
                onIgnore={() => onToggle(item.question.id)}
                onMerge={item.question.derived ? undefined : () => setMergeFrom(item.question)}
              >
                {item.question.type === 'open' && (
                  <OpenText question={item.question} stat={stats[item.question.id]} result={aiResults[item.question.id]} hasKey={hasKey} onOpenSettings={onOpenSettings} onRun={onRun} />
                )}
                {item.question.derived && scoreFormsEnabled && (
                  <label className="inline score-form">
                    得分形式
                    <select value={dataset.scoreForms?.[item.question.derived.groupId] ?? 'mean'} onChange={(e) => onScoreForm(item.question.derived!.groupId, e.target.value as ScoreForm)}>
                      {(Object.keys(SCORE_FORM_LABELS) as ScoreForm[]).map((form) => (
                        <option key={form} value={form}>
                          {SCORE_FORM_LABELS[form]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </QuestionCard>
            )}
              </div>
            );
          })}
        </div>
        {included.length === 0 && <p className="empty">所有题目都被忽略了，在左侧「未纳入分析的列」里可以恢复。</p>}
      </main>

      {mergeFrom && (
        <Modal title="合并为题组" wide onClose={() => setMergeFrom(null)}>
          <MergeForm
            source={mergeFrom}
            candidates={included.filter((q) => q.id !== mergeFrom.id && !q.derived)}
            onCancel={() => setMergeFrom(null)}
            onConfirm={(ids, name) => {
              onMergeQuestions(ids, name);
              setMergeFrom(null);
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function MergeForm({ source, candidates, onCancel, onConfirm }: { source: Question; candidates: Question[]; onCancel: () => void; onConfirm: (ids: string[], title: string) => void }) {
  const [selected, setSelected] = useState<string[]>([source.id]);
  const [title, setTitle] = useState('');
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const shown = candidates.filter((q) => !term || q.title.toLowerCase().includes(term));
  const allShownSelected = shown.length > 0 && shown.every((q) => selected.includes(q.id));
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleAll = () => {
    const ids = new Set(shown.map((q) => q.id));
    setSelected((s) =>
      allShownSelected
        ? s.filter((id) => id === source.id || !ids.has(id))
        : [...new Set([...s, ...shown.map((q) => q.id)])],
    );
  };

  return (
    <form
      className="ai-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (selected.length >= 2) onConfirm(selected, title || source.title);
      }}
    >
      <label className="field">
        <span>题组名称</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={source.title} />
      </label>
      <div className="field">
        <div className="merge-field-head">
          <span>选择要并入的题目（至少 2 道）</span>
          <span className="merge-actions">
            <button type="button" className="link" onClick={toggleAll} disabled={!shown.length}>
              {allShownSelected ? '取消全选' : '全选'}
            </button>
            <span className="merge-count">已选 {selected.length} 道</span>
          </span>
        </div>
        <input className="merge-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索题目" aria-label="搜索要合并的题目" />
        <div className="merge-list">
          <label className="merge-item merge-source">
            <input type="checkbox" checked disabled />
            <span className="merge-title">{source.title}</span>
            <small>
              {TYPE_LABELS[source.type]} · 当前题
            </small>
          </label>
          {shown.map((q) => (
            <label key={q.id} className={`merge-item${selected.includes(q.id) ? ' merge-selected' : ''}`}>
              <input type="checkbox" checked={selected.includes(q.id)} onChange={() => toggle(q.id)} />
              <span className="merge-title">{q.title}</span>
              <small>
                {TYPE_LABELS[q.type]}
                {q.type !== 'scale' ? ' · 不参与信度' : ''}
              </small>
            </label>
          ))}
          {shown.length === 0 && <p className="merge-empty">没有匹配的题目</p>}
        </div>
        {(() => {
          const chosen = [source, ...candidates.filter((q) => selected.includes(q.id))];
          const nonScale = chosen.filter((q) => q.type !== 'scale').length;
          return nonScale > 0 ? (
            <p className="hint">其中 {nonScale} 道不是量表题：题组仍会显示它们，但 α、KMO、ω 只用其中的量表子题计算。</p>
          ) : null;
        })()}
      </div>
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>
          取消
        </button>
        <button className="btn primary" disabled={selected.length < 2}>
          合并
        </button>
      </div>
    </form>
  );
}
