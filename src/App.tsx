import { useEffect, useMemo, useRef, useState } from 'react';
import { Brand, Home } from './components/Home.tsx';
import { ProjectLinks } from './components/ProjectLinks.tsx';
import { Workspace } from './components/Workspace.tsx';
import { Report } from './components/Report.tsx';
import { ComparePage, comparisonFor, isGroupQuestion, pickStillValid } from './components/Compare.tsx';
import type { ComparisonPick } from './components/Compare.tsx';
import { CorrelationPage } from './components/Correlation.tsx';
import { correlationFor, isCorrQuestion } from './lib/correlation.ts';
import { withMedianIntervals } from './lib/compare.ts';
import type { Comparison } from './lib/compare.ts';
import type { Interval } from './lib/intervals.ts';
import { Modal } from './components/Modal.tsx';
import { CleaningPanel } from './components/CleaningPanel.tsx';
import { AISettings, currentConfig } from './components/AISettings.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { applyMissingCandidates, decodeText, parseFile } from './lib/parse.ts';
import { applyQuestionMap, parseQualtricsQuestions, splitSurveyFiles } from './lib/qualtricsMap.ts';
import { buildFindings, computeStat, numericSamples, validRowCount, withBootstrap } from './lib/stats.ts';
import type { Stat } from './lib/stats.ts';
import { answersOf } from './lib/stats.ts';
import { reliability } from './lib/reliability.ts';
import type { Reliability } from './lib/reliability.ts';
import { analysisRows, cleaningSummary } from './lib/cleaning.ts';
import { withUserSchema } from './lib/schemaInference.ts';
import type { CleaningSummary } from './lib/cleaning.ts';
import { scoreStates, setScore, withScores } from './lib/scores.ts';
import type { ScoreState } from './lib/scores.ts';
import { bootstrapPool } from './lib/bootstrapPool.ts';
import { includedItems, mergeQuestions, moveGroupMember, renameGroup, splitGroup, toggleIncluded, toggleReversed } from './lib/groups.ts';
import { summarizeOpenQuestion } from './lib/ai.ts';
import { loadKey, loadRetain, saveRetain } from './lib/storage.ts';
import { clearSnapshot, loadSnapshot, saveSnapshot } from './lib/snapshot.ts';
import type { WorkspaceSnapshot } from './lib/snapshot.ts';
import { formatDateTime } from './lib/text.ts';
import { buildReportHtml } from './lib/exportHtml.ts';
import { downloadText, reportFileName } from './lib/reportFile.ts';
import { exportReportPdf, previewReportPdf } from './lib/exportPdf.ts';
import { MAX_PDF_CHARTS } from './lib/limits.ts';
import type { AIResult, Cleaning, Dataset, MissingCandidate, Question, QuestionType, ScoreMissing } from './types.ts';
import { PRO_MODE_OFF } from './types.ts';
import type { ProModeOptions, ScoreForm } from './types.ts';
import { setScoreForm } from './lib/scores.ts';
import { reliabilityExtras } from './lib/reliabilityExtras.ts';
import type { ReliabilityExtras } from './lib/reliabilityExtras.ts';
import { ProModePanel } from './components/ProModePanel.tsx';
import { DataPage } from './components/DataPage.tsx';
import { DiagnosticsPage } from './components/DiagnosticsPage.tsx';
import { buildDiagnostics } from './lib/diagnostics.ts';

type View = 'home' | 'data' | 'workspace' | 'compare' | 'correlation' | 'diagnostics' | 'report';

function readHash(): View {
  if (location.hash === '#/data') return 'data';
  if (location.hash === '#/workspace') return 'workspace';
  if (location.hash === '#/report') return 'report';
  if (location.hash === '#/compare') return 'compare';
  if (location.hash === '#/correlation') return 'correlation';
  if (location.hash === '#/diagnostics') return 'diagnostics';
  return 'home';
}

const DEMO_NAME = '大学生AI工具使用调查（示例）.csv';

export default function App() {
  const [dataset, setDataset] = useState<Dataset | null>(null);
  const [title, setTitle] = useState('');
  const [aiResults, setAiResults] = useState<Record<string, AIResult>>({});
  const [aiOpen, setAiOpen] = useState(false);
  const [hasKey, setHasKey] = useState(() => loadKey() !== '');
  const [view, setView] = useState<View>(readHash);
  const [pendingJump, setPendingJump] = useState<number | null>(null);
  const [pick, setPick] = useState<ComparisonPick | null>(null);
  const [pickNotice, setPickNotice] = useState('');
  // 相关分析选的变量；和交叉分析一样默认只存在内存里。
  const [corrVars, setCorrVars] = useState<string[]>([]);
  // 专业模式：报告页的开关，默认全关；默认只在内存里。
  const [pro, setPro] = useState<ProModeOptions>(PRO_MODE_OFF);
  const [proOpen, setProOpen] = useState(false);
  // 本机保留：默认关闭；开启后写入 IndexedDB，24 小时过期。
  const [retain, setRetain] = useState(loadRetain);
  const [retainOpen, setRetainOpen] = useState(false);
  const [retainError, setRetainError] = useState('');
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const retainRef = useRef(retain);
  retainRef.current = retain;
  const datasetRef = useRef<Dataset | null>(dataset);
  datasetRef.current = dataset;
  // 一键 PDF 的进度；非空时按钮换成进度与取消。
  const [exportState, setExportState] = useState<{ done: number; total: number } | null>(null);
  const [cancellingExport, setCancellingExport] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<string[] | null>(null);
  const [pdfPreviewBusy, setPdfPreviewBusy] = useState(false);
  const [pdfPreviewError, setPdfPreviewError] = useState('');
  const [eagerReportCharts, setEagerReportCharts] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const cancelExport = useRef(false);

  const latest = useRef(dataset);
  latest.current = dataset;

  // 题目对象在改题型/忽略时才会换新，按 rows + 题目对象缓存统计，避免每次编辑重跑全量 Bootstrap。
  // 专业模式打开分布描述时，统计对象多一个 shape 字段，所以两种口径各用一份缓存。
  const statCaches = useRef({
    plain: new WeakMap<Record<string, string>[], WeakMap<Question, Stat>>(),
    shape: new WeakMap<Record<string, string>[], WeakMap<Question, Stat>>(),
  });
  const statCache = () => (pro.distribution ? statCaches.current.shape : statCaches.current.plain);

  // 数值题的区间在后台线程补上，每补上一道题就重取一次 stats。
  const [bootTick, setBootTick] = useState(0);
  const booting = useRef(new WeakSet<Question>());

  useEffect(() => {
    const sync = () => setView(readHash());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  // 只在首页加载副本，不自动恢复；用户点“继续上次分析”后才进入数据。
  useEffect(() => {
    let cancelled = false;
    void loadSnapshot().then((next) => {
      if (!cancelled && !datasetRef.current) setSnapshot(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // 本机保留默认关闭；开启后防抖写入，避免每次输入都碰 IndexedDB。
  useEffect(() => {
    if (!retain || !dataset) return;
    const timer = window.setTimeout(() => {
      if (!retainRef.current) return;
      const record: WorkspaceSnapshot = {
        version: 1,
        savedAt: Date.now(),
        title,
        dataset,
        aiResults,
        pro,
        pick: pick ? { group: pick.group, compare: pick.compare } : null,
        corrVars,
      };
      void saveSnapshot(record)
        .then(() => {
          if (!retainRef.current) {
            void clearSnapshot();
            return;
          }
          setSnapshot(record);
          setRetainError('');
        })
        .catch((e) => setRetainError(e instanceof Error ? e.message : '写入本机副本失败'));
    }, 600);
    return () => window.clearTimeout(timer);
  }, [retain, dataset, title, aiResults, pro, pick, corrVars]);

  // 没开本机保留、或最近一次保存失败时，离开页面先让浏览器确认。
  useEffect(() => {
    const safelyStored = retain && snapshot !== null && !retainError;
    if (!dataset || safelyStored) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      const win = window as Window & { __readoutReloading?: boolean };
      if (win.__readoutReloading) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dataset, retain, snapshot, retainError]);

  const go = (next: View) => {
    const hash = next === 'home' ? '' : `#/${next}`;
    if (location.hash === hash || (next === 'home' && location.hash === '#')) setView(next);
    else location.hash = hash;
  };

  // 切换页面总是从顶部开始；诊断页的「查看」随后会滚到目标卡片。
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [view]);

  // 每次进入报告或换数据后先懒挂图表；导出时 prepareReportCharts 再临时全量挂载。
  useEffect(() => {
    if (view === 'report') setEagerReportCharts(false);
  }, [view, dataset?.importedAt]);

  // 诊断页的「查看」：回到工作台对应卡片并高亮短暂一下。
  const jumpToCard = (index: number) => {
    setPendingJump(index);
    go('workspace');
  };

  const loadQuestionMap = async (file: File) => {
    const { text } = decodeText(await file.arrayBuffer());
    const map = parseQualtricsQuestions(text);
    if (Object.keys(map).length === 0) throw new Error('没有读到 qnames/question 两列，无法应用题干映射。');
    setDataset((d) => (d ? applyQuestionMap(d, map) : d));
  };

  const adopt = (ds: Dataset, name: string) => {
    // 换文件就丢掉上一份副本，哪怕首页的异步读取还没把 snapshot 放进状态。
    void clearSnapshot();
    setSnapshot(null);
    setDataset(ds);
    setPick(null);
    setPickNotice('');
    setCorrVars([]);
    setAiResults({});
    setTitle(name.replace(/\.[^.]+$/, ''));
    go('workspace');
  };

  const replaceDataset = (next: Dataset) => setDataset(next);

  const applyBulkLabels = (updates: Record<string, { value: string; label: string }[]>) =>
    setDataset((d) =>
      d
        ? {
            ...d,
            questions: d.questions.map((q) => (updates[q.id] ? { ...q, valueLabels: updates[q.id] } : q)),
          }
        : d,
    );

  const applyMissing = (candidates: MissingCandidate[]) => {
    setDataset((d) => {
      if (!d) return d;
      const selected = new Set(candidates.map((c) => c.id));
      const remaining = (d.missingCandidates ?? []).filter((c) => !selected.has(c.id));
      const next = applyMissingCandidates(d, candidates);
      return remaining.length > 0 ? { ...next, missingCandidates: remaining } : next;
    });
  };

  const clearRetained = () => {
    retainRef.current = false;
    void clearSnapshot();
    setSnapshot(null);
    setRetain(false);
    saveRetain(false);
    setRetainError('');
  };

  const changeRetain = (next: boolean) => {
    retainRef.current = next;
    setRetain(next);
    saveRetain(next);
    setRetainError('');
    if (!next) {
      void clearSnapshot();
      setSnapshot(null);
    }
  };

  const restoreSnapshot = () => {
    if (!snapshot) return;
    setDataset(snapshot.dataset);
    setTitle(snapshot.title || snapshot.dataset.fileName.replace(/\.[^.]+$/, ''));
    setAiResults(snapshot.aiResults);
    setPro(snapshot.pro);
    setPick(snapshot.pick && pickStillValid(snapshot.dataset, snapshot.pick) ? snapshot.pick : null);
    setCorrVars(snapshot.corrVars);
    setRetain(true);
    saveRetain(true);
    setRetainError('');
    go('workspace');
  };

  // 报告的三个出口都基于当前屏幕上的这份 DOM，导出不会改动分析状态。
  const reportElement = () => document.querySelector<HTMLElement>('.report-wrap .page');

  // 报告页默认懒挂图表；真正导出/打印时才把全部图表挂上来并等待 SVG 就绪。
  const prepareReportCharts = async (shouldCancel?: () => boolean): Promise<boolean> => {
    setEagerReportCharts(true);
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (shouldCancel?.()) return false;
      const charts = Array.from(document.querySelectorAll<HTMLElement>('.report-wrap .chart'));
      if (charts.length === 0 || charts.every((chart) => chart.querySelector('svg'))) return true;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    return !shouldCancel?.();
  };
  const exportHtml = async () => {
    if (exportState) return;
    await prepareReportCharts();
    const el = reportElement();
    if (!el) return;
    downloadText(reportFileName(title, 'html'), buildReportHtml(el.outerHTML, title || '问卷分析报告'));
  };
  const exportPdf = async () => {
    const el = reportElement();
    if (!el || exportState) return;
    cancelExport.current = false;
    setCancellingExport(false);
    setExportState({ done: 0, total: 0 });
    try {
      const ready = await prepareReportCharts(() => cancelExport.current);
      if (!ready) return;
      await exportReportPdf({
        element: el,
        title: title || '问卷分析报告',
        scale: pdfBlocked ? 1.25 : 2,
        onProgress: (done, total) => setExportState({ done, total }),
        shouldCancel: () => cancelExport.current,
      });
    } finally {
      setExportState(null);
      setCancellingExport(false);
    }
  };
  const previewPdf = async () => {
    const el = reportElement();
    if (!el || pdfPreviewBusy) return;
    setPdfPreviewBusy(true);
    setPdfPreviewError('');
    try {
      const pages = await previewReportPdf({ element: el, maxPages: 3 });
      setPdfPreview(pages);
    } catch (e) {
      setPdfPreviewError(e instanceof Error ? e.message : 'PDF 预览生成失败。');
    } finally {
      setPdfPreviewBusy(false);
    }
  };
  const startPrint = async () => {
    // 先关掉提示层再打印，避免提示层被一起印进 PDF；打印前同样要挂齐图表。
    setPrintOpen(false);
    await prepareReportCharts();
    requestAnimationFrame(() => window.print());
  };

  const load = async (file: File) => {
    adopt(await parseFile(file), file.name);
  };

  const loadMany = async (files: File[]) => {
    const { data, mapping } = splitSurveyFiles(files);
    if (!data) throw new Error('没有找到问卷数据文件。');
    const ds = await parseFile(data);
    if (!mapping) {
      adopt(ds, data.name);
      return;
    }
    const { text } = decodeText(await mapping.arrayBuffer());
    const map = parseQualtricsQuestions(text);
    if (Object.keys(map).length === 0) throw new Error('映射文件里没有 qnames/question 两列。');
    if (ds.format?.id !== 'qualtrics') throw new Error('题干映射只适用于 Qualtrics 导出。');
    adopt(applyQuestionMap(ds, map), data.name);
  };

  const loadDemo = async () => {
    const res = await fetch(`${import.meta.env.BASE_URL}demo-survey.csv`);
    if (!res.ok) throw new Error('示例数据加载失败，请确认 public/demo-survey.csv 存在。');
    const text = await res.text();
    // 去掉 BOM 后按 UTF-8 重建，保证与用户上传同一解析路径。
    const file = new File([text.replace(/^\ufeff/, '')], DEMO_NAME, { type: 'text/csv' });
    adopt(await parseFile(file), file.name);
  };

  // 计入分析的问卷。没有清洗设置时就是 dataset.rows 本身；原始行、清洗设置和纳入的题都没变时沿用同一个数组，统计缓存才用得上。
  const includedKey = dataset ? dataset.questions.filter((q) => q.included).map((q) => q.id).join(' ') : '';
  const missingKey = dataset ? dataset.questions.map((q) => `${q.id}:${(q.missingCodes ?? []).join(',')}`).join('|') : '';
  const baseRows = useMemo(() => (dataset ? analysisRows(dataset) : []), [dataset?.rows, dataset?.cleaning, dataset?.excludeUnfinished, includedKey, missingKey]);
  // 维度得分：题目和每一行的得分都在这里算出来，不写回原始数据。定义没变时沿用同一份状态，带得分列的行才不会换新。
  const scoreRef = useRef<{ rows: Record<string, string>[]; states: ScoreState[] }>({ rows: [], states: [] });
  const scoreList = useMemo(() => {
    const next = dataset ? scoreStates(dataset, baseRows) : [];
    const prev = scoreRef.current;
    const same =
      prev.rows === baseRows &&
      prev.states.length === next.length &&
      prev.states.every((p, i) => p.group === next[i].group && p.missing === next[i].missing && p.question === next[i].question);
    const states = same ? prev.states : next;
    scoreRef.current = { rows: baseRows, states };
    return states;
  }, [dataset, baseRows]);
  const scoredRows = useMemo(() => withScores(baseRows, scoreList), [baseRows, scoreList]);
  // 分析用的数据集：维度得分作为一道数值题，紧跟在它的题组后面。
  const analysis = useMemo(() => {
    const derived = new Map(scoreList.flatMap((s) => (s.question && s.missing ? [[s.group.id, s.question] as [string, Question]] : [])));
    if (!dataset || derived.size === 0) return dataset;
    // 题组卡片画在第一个成员的位置，得分就插在它后面；合并出来的题组成员不一定相邻。
    const anchor = new Map<string, number>();
    dataset.questions.forEach((q, i) => {
      if (q.groupId && derived.has(q.groupId) && !anchor.has(q.groupId)) anchor.set(q.groupId, i);
    });
    const questions: Question[] = [];
    dataset.questions.forEach((q, i) => {
      questions.push(q);
      if (q.groupId && anchor.get(q.groupId) === i) questions.push(derived.get(q.groupId)!);
    });
    return { ...dataset, questions };
  }, [dataset, scoreList]);
  // 分组题被改成其他题型或忽略后，交叉分析的选择随之作废；对比题被忽略或得分被移除时也一样。
  useEffect(() => {
    if (!analysis || !pick || pickStillValid(analysis, pick)) return;
    setPick(null);
    setPickNotice(isGroupQuestion(analysis.questions.find((q) => q.id === pick.group)) ? '对比题不可用了（被忽略、改了题型或移除了得分），交叉分析已清空。' : '分组题须为未被忽略的单选题，交叉分析已清空。');
  }, [analysis, pick]);
  const stats = useMemo(() => {
    const map: Record<string, Stat> = {};
    if (!analysis) return map;
    for (const q of analysis.questions) {
      if (!q.included) continue;
      // 普通题目读原始行，得分题目读带得分列的行；两组行的身份各自稳定，缓存互不干扰。
      const rows = q.derived ? scoredRows : baseRows;
      const caches = statCache();
      let cache = caches.get(rows);
      if (!cache) {
        cache = new WeakMap();
        caches.set(rows, cache);
      }
      let stat = cache.get(q);
      if (!stat) {
        stat = computeStat(q, rows, { deferBootstrap: true, shape: pro.distribution });
        cache.set(q, stat);
      }
      map[q.id] = stat;
    }
    return map;
  }, [analysis, scoredRows, baseRows, bootTick, pro.distribution]);
  // 首屏不等重抽样：点估计和直方图先渲染，再把缺区间的数值题交给后台线程。
  useEffect(() => {
    if (!analysis) return;
    for (const q of analysis.questions) {
      const stat = stats[q.id];
      if (!stat || stat.kind !== 'numeric' || !stat.ciPending || booting.current.has(q)) continue;
      const rows = q.derived ? scoredRows : baseRows;
      booting.current.add(q);
      bootstrapPool.run(numericSamples(q, rows), (boot) => {
        booting.current.delete(q);
        // 期间换了文件或改过这道题时，写进去的是旧对象的结果，不会再被读到。
        statCache().get(rows)?.set(q, withBootstrap(stat, boot));
        setBootTick((t) => t + 1);
      });
    }
  }, [analysis, stats, scoredRows, baseRows, pro.distribution]);
  // 各组中位数的区间在后台线程算：均值和差值先出，算完一组补一组。
  const baseComparison = useMemo(() => (analysis ? comparisonFor(analysis, pick, scoredRows, pro) : null), [analysis, pick, scoredRows, pro.on, pro.correction, pro.rankTest, pro.continuity]);
  const corr = useMemo(() => (analysis ? correlationFor(analysis, corrVars, scoredRows, { adjust: pro.correction, rank: pro.spearman }) : null), [analysis, corrVars, scoredRows, pro.correction, pro.spearman]);
  // 选的题被忽略、改了题型或被移除后，相关分析的变量跟着去掉。
  useEffect(() => {
    if (!analysis) return;
    setCorrVars((prev) => {
      const keep = prev.filter((id) => isCorrQuestion(analysis.questions.find((q) => q.id === id)));
      return keep.length === prev.length ? prev : keep;
    });
  }, [analysis]);
  const toggleCorr = (id: string) => setCorrVars((prev) => (prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]));
  const [medianCis, setMedianCis] = useState<{ for: Comparison; done: (Interval | null | undefined)[] } | null>(null);
  const comparing = useRef(new WeakSet<Comparison>());
  const currentComparison = useRef(baseComparison);
  currentComparison.current = baseComparison;
  const comparison = useMemo(
    () => (baseComparison?.medianPending && medianCis?.for === baseComparison ? withMedianIntervals(baseComparison, medianCis.done) : baseComparison),
    [baseComparison, medianCis],
  );
  useEffect(() => {
    const base = baseComparison;
    if (!base?.medianPending || !base.medianSamples || comparing.current.has(base)) return;
    comparing.current.add(base);
    const samples = base.medianSamples;
    samples.forEach((xs, gi) => {
      bootstrapPool.run(xs, (boot) => {
        // 期间换了分组题或对比题：旧结果不再使用。
        if (currentComparison.current !== base) return;
        setMedianCis((s) => {
          const done = s?.for === base ? [...s.done] : samples.map(() => undefined);
          done[gi] = boot.median;
          return { for: base, done };
        });
      });
    });
  }, [baseComparison]);
  // 报告要等所有区间到齐才能打印：数值题每道算一处，交叉分析每组各算一处。
  const pendingIntervals = useMemo(() => {
    const questions = Object.values(stats).filter((s) => s.kind === 'numeric' && s.ciPending).length;
    const groups = baseComparison?.medianSamples?.length ?? 0;
    const settled = medianCis?.for === baseComparison ? medianCis.done.filter((ci) => ci !== undefined).length : 0;
    return questions + groups - settled;
  }, [stats, baseComparison, medianCis]);
  // 图片版 PDF 的成本主要来自报告图表数，而不是行数；超限时保留 HTML/打印路径。
  const pdfChartCount = useMemo(
    () => (analysis ? analysis.questions.filter((q) => q.included && stats[q.id] && stats[q.id].kind !== 'open').length : 0),
    [analysis, stats],
  );
  const pdfBlocked = pdfChartCount > MAX_PDF_CHARTS;
  const findings = useMemo(() => (analysis ? buildFindings(baseRows, analysis.questions, stats) : []), [analysis, baseRows, stats]);
  // 题组的信度：有两道以上量表子题时才有结果。反向标记一变，题目对象换新，这里跟着重算。
  const reliabilities = useMemo(() => {
    const map: Record<string, Reliability | null> = {};
    if (!dataset) return map;
    for (const g of dataset.groups) map[g.id] = reliability(dataset.questions.filter((q) => q.groupId === g.id && q.included), baseRows);
    return map;
  }, [dataset, baseRows]);
  // 专业模式的信度扩展：α 区间、KMO、Bartlett、单因子 ω。
  const extras = useMemo(() => {
    const map: Record<string, ReliabilityExtras | null> = {};
    if (!dataset) return map;
    for (const g of dataset.groups) map[g.id] = reliabilityExtras(dataset.questions.filter((q) => q.groupId === g.id && q.included), baseRows, pro);
    return map;
  }, [dataset, baseRows, pro.alphaCI, pro.factorCheck, pro.on]);
  const cleaning = useMemo<CleaningSummary | null>(() => (dataset ? cleaningSummary(dataset) : null), [dataset]);
  const applyCleaning = (next: Cleaning | undefined) => setDataset((d) => (d ? { ...d, cleaning: next } : d));

  const changeMultiSeparator = (id: string, separator: string) =>
    setDataset((d) =>
      d
        ? {
            ...d,
            questions: d.questions.map((q) => (q.id === id ? { ...q, multiSeparator: separator || undefined } : q)),
          }
        : d,
    );

  const changeLabels = (id: string, labels: { value: string; label: string }[]) =>
    setDataset((d) =>
      d
        ? {
            ...d,
            questions: d.questions.map((q) => (q.id === id ? { ...q, ...(labels.length > 0 ? { valueLabels: labels } : { valueLabels: undefined }) } : q)),
          }
        : d,
    );

  const changeMissing = (id: string, codes: string[]) =>
    setDataset((d) => {
      if (!d) return d;
      const missingCandidates = (d.missingCandidates ?? [])
        .map((c) => ({ ...c, questionIds: c.questionIds.filter((qid) => qid !== id) }))
        .filter((c) => c.questionIds.length > 0);
      return {
        ...d,
        questions: d.questions.map((q) => (q.id === id ? { ...q, ...(codes.length > 0 ? { missingCodes: codes } : { missingCodes: undefined }) } : q)),
        ...(d.missingCandidates ? { missingCandidates: missingCandidates.length > 0 ? missingCandidates : undefined } : {}),
      };
    });

  const changeType = (id: string, type: QuestionType) =>
    setDataset((d) =>
      d
        ? {
            ...d,
            questions: d.questions.map((q) => (q.id === id ? withUserSchema(q, type) : q)),
          }
        : d,
    );

  const applySchemaSuggestions = (ids: string[]) =>
    setDataset((d) =>
      d
        ? {
            ...d,
            questions: d.questions.map((q) => (ids.includes(q.id) && q.schema?.suggested ? withUserSchema(q, q.schema.suggested) : q)),
          }
        : d,
    );

  const confirmSchemas = (ids: string[]) =>
    setDataset((d) =>
      d
        ? {
            ...d,
            questions: d.questions.map((q) => (ids.includes(q.id) && q.schema ? { ...q, schema: { ...q.schema, confirmed: true } } : q)),
          }
        : d,
    );

  const toggleUnfinished = (value: boolean) => setDataset((d) => (d ? { ...d, excludeUnfinished: value } : d));

  const toggle = (id: string) => setDataset((d) => (d ? toggleIncluded(d, id) : d));

  const mergeIntoGroup = (ids: string[], groupTitle: string) => setDataset((d) => (d ? mergeQuestions(d, ids, groupTitle) : d));
  const renameIntoGroup = (groupId: string, groupTitle: string) => setDataset((d) => (d ? renameGroup(d, groupId, groupTitle) : d));
  const moveGroupItem = (groupId: string, questionId: string, delta: -1 | 1) => setDataset((d) => (d ? moveGroupMember(d, groupId, questionId, delta) : d));
  const split = (groupId: string) => setDataset((d) => (d ? splitGroup(d, groupId) : d));
  const reverse = (id: string) => setDataset((d) => (d ? toggleReversed(d, id) : d));
  const score = (groupId: string, missing: ScoreMissing | null) => setDataset((d) => (d ? setScore(d, groupId, missing) : d));
  const scoreForm = (groupId: string, form: ScoreForm) => setDataset((d) => (d ? setScoreForm(d, groupId, form) : d));

  const runAI = async (q: Question) => {
    if (!dataset) return;
    const snapshot = dataset;
    const valid = answersOf(q, baseRows).valid;
    const result = await summarizeOpenQuestion(currentConfig(), q.title, valid);
    // 期间换了文件或改了清洗设置，就不要把结果写到新数据上；只调整题型不影响同一列的归纳结果。
    if (latest.current?.rows === snapshot.rows && latest.current?.cleaning === snapshot.cleaning) setAiResults((r) => ({ ...r, [q.id]: result }));
  };

  const [cleaningOpen, setCleaningOpen] = useState(false);
  const showData = view === 'data' && !!dataset;
  const showReport = view === 'report' && !!dataset;
  const showWorkspace = view === 'workspace' && !!dataset;
  const showCompare = view === 'compare' && !!dataset;
  const showCorrelation = view === 'correlation' && !!dataset;
  const showDiagnostics = view === 'diagnostics' && !!dataset;
  // 卡片顺序与工作台一致，诊断里的「查看」用它跳回对应卡片。
  const cardItems = useMemo(() => (analysis ? includedItems(analysis) : []), [analysis]);
  const diagnostics = useMemo(
    () => (analysis ? buildDiagnostics({ dataset: analysis, items: cardItems, stats, reliabilities, extras, rows: baseRows }) : null),
    [analysis, cardItems, stats, reliabilities, extras, baseRows],
  );
  // 顶栏按钮上的启用项数，以及报告顶部的一行摘要（让“打开后报告变了什么”一眼可见）。
  const proCount = [
    pro.correction !== null,
    pro.effectSize,
    pro.alphaCI,
    pro.distribution || pro.missingTable,
    pro.apaTables,
    pro.spearman,
    pro.rankTest,
    pro.scoreForms,
    pro.factorCheck,
    pro.continuity,
  ].filter(Boolean).length;
  const proSummary = pro.on
    ? [
        pro.correction ? `${pro.correction === 'holm' ? 'Holm' : 'BH'} 校正` : '',
        pro.effectSize ? "Cramér's V" : '',
        pro.alphaCI ? 'α 区间' : '',
        pro.distribution || pro.missingTable ? '偏度/峰度 · 缺失率' : '',
        pro.apaTables ? '三线表' : '',
        pro.spearman ? 'Spearman' : '',
        pro.rankTest ? '秩检验' : '',
        pro.scoreForms ? '得分形式' : '',
        pro.factorCheck ? 'KMO / ω' : '',
        pro.continuity ? 'Yates' : '',
      ].filter(Boolean)
    : [];

  return (
    <>
      {showData || showWorkspace || showCompare || showCorrelation || showDiagnostics || showReport ? (
        <header className={`topbar${showReport ? ' report-topbar' : ''}${showData ? ' data-topbar' : ''}`}>
          {showReport ? (
            <div className="report-masthead">
              <button type="button" className="link report-back" onClick={() => go('workspace')}>
                ← 返回工作台
              </button>
              <span className="report-masthead-title">Readout</span>
              <span className="report-masthead-sub">问卷分析报告</span>
            </div>
          ) : (
            <>
              <Brand onClick={() => go('home')} />
              <nav className="topbar-nav" aria-label="页面">
                <button className={showData ? 'active' : ''} onClick={() => go('data')}>
                  数据
                </button>
                <button className={showWorkspace ? 'active' : ''} onClick={() => go('workspace')}>
                  工作台
                </button>
                <button className={showCompare ? 'active' : ''} onClick={() => go('compare')}>
                  交叉分析
                </button>
                <button className={showCorrelation ? 'active' : ''} onClick={() => go('correlation')}>
                  相关分析
                </button>
                <button className={showDiagnostics ? 'active' : ''} onClick={() => go('diagnostics')}>
                  数据诊断
                </button>
              </nav>
            </>
          )}
          <div className="topbar-actions">
            <ProjectLinks className="topbar-project-links" />
            <button
              type="button"
              className={`btn ghost retain-toggle${retain ? ' on' : ''}`}
              onClick={() => {
                setRetainError('');
                setRetainOpen(true);
              }}
              title="默认不保存；开启后问卷数据只留在本机 24 小时，可随时清除"
            >
              本机保留{retain ? ' · 开' : ''}
            </button>
            <button className={`btn ghost pro-toggle${pro.on ? ' on' : ''}`} onClick={() => setProOpen(true)} title="专业模式：多重比较校正、效应量、分布描述与非参数检验">
              专业模式{pro.on ? ` · ${proCount} 项` : ''}
            </button>
            <button className="btn ghost" onClick={() => setAiOpen(true)}>
              模型设置
            </button>
            {showReport ? (
              <button className="btn primary" onClick={() => setPrintOpen(true)} disabled={pendingIntervals > 0 || !!exportState}>
                打印 / 另存为 PDF
              </button>
            ) : (
              <button className="btn primary" onClick={() => go('report')}>
                生成报告
              </button>
            )}
          </div>
        </header>
      ) : null}

      <ErrorBoundary key={`${view}:${dataset?.importedAt ?? ''}`}>
        {showData && dataset ? (
          <DataPage
            dataset={dataset}
            rows={baseRows}
            onChangeType={changeType}
            onToggle={toggle}
            onToggleReverse={reverse}
            onMergeQuestions={mergeIntoGroup}
            onSplitGroup={split}
            onApplyMissing={applyMissing}
            onChangeMissing={changeMissing}
            onChangeLabels={changeLabels}
            onChangeMultiSeparator={changeMultiSeparator}
            onReplaceDataset={replaceDataset}
            onApplyBulkLabels={applyBulkLabels}
            onRenameGroup={renameIntoGroup}
            onMoveGroupMember={moveGroupItem}
          />
        ) : showWorkspace && analysis ? (
          <Workspace
            dataset={analysis}
            jumpTo={pendingJump}
            onJumpDone={() => setPendingJump(null)}
            stats={stats}
            findings={findings}
            title={title}
            onTitle={setTitle}
            onChangeType={changeType}
            onToggle={toggle}
            onMergeQuestions={mergeIntoGroup}
            onSplitGroup={split}
            onLoad={load}
            onLoadMany={loadMany}
            onApplySchemaSuggestions={applySchemaSuggestions}
            onConfirmSchemas={confirmSchemas}
            onToggleUnfinished={toggleUnfinished}
            onDemo={loadDemo}
            aiResults={aiResults}
            hasKey={hasKey}
            onOpenSettings={() => setAiOpen(true)}
            onRun={runAI}
            reliabilities={reliabilities}
            extras={extras}
            onToggleReversed={reverse}
            rows={baseRows}
            scoreStates={scoreList}
            onScore={score}
            onScoreForm={scoreForm}
            scoreFormsEnabled={pro.on && pro.scoreForms}
            proDistribution={pro.on && pro.distribution}
            proMissingRate={pro.on && pro.missingTable}
            cleaning={cleaning}
            onOpenCleaning={() => setCleaningOpen(true)}
            onQuestionMap={loadQuestionMap}
          />
        ) : showCompare && analysis ? (
          <ComparePage
            pro={pro}
            dataset={analysis}
            pick={pick}
            notice={pickNotice}
            onSelect={(next) => {
              setPickNotice('');
              setPick(next);
            }}
            comparison={comparison}
          />
        ) : showCorrelation && analysis ? (
          <CorrelationPage dataset={analysis} selected={corrVars} onToggle={toggleCorr} onClear={() => setCorrVars([])} corr={corr} pro={pro} />
        ) : showDiagnostics && analysis && diagnostics ? (
          <DiagnosticsPage
            dataset={analysis}
            items={cardItems}
            rows={scoredRows}
            diagnostics={diagnostics}
            corr={corr}
            pro={pro}
            valid={validRowCount(analysis, baseRows)}
            onJump={jumpToCard}
            onOpenPro={() => setProOpen(true)}
            onGoCorrelation={() => go('correlation')}
          />
        ) : showReport && analysis ? (
          <div className="report-wrap">
            {pro.on && (
              <p className="pro-summary">
                <span>专业口径：{proSummary.join(' · ')}</span>
                <button type="button" className="link" onClick={() => document.getElementById('r-quality')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                  查看数据质量
                </button>
              </p>
            )}
            <div className="report-bar">
              <p className="report-tip">导出或打印的文件包含问卷的聚合结果与开放题引文，请自行确认分享范围。</p>
              <div className="report-exports">
                {exportState ? (
                  <div className="export-progress" role="status">
                    <span>
                      {cancellingExport ? '正在取消…' : exportState.done === 0 ? '正在准备 PDF…' : `正在生成 PDF ${exportState.done}/${exportState.total}`}
                    </span>
                    <span className={`export-progress-track${exportState.total === 0 ? ' indeterminate' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={Math.max(exportState.total, 1)} aria-valuenow={exportState.done}>
                      <span style={{ width: exportState.total === 0 ? '35%' : `${Math.min(100, (exportState.done / exportState.total) * 100)}%` }} />
                    </span>
                    <button
                      type="button"
                      className="link"
                      disabled={cancellingExport}
                      onClick={() => {
                        cancelExport.current = true;
                        setCancellingExport(true);
                      }}
                    >
                      {cancellingExport ? '正在取消…' : '取消'}
                    </button>
                  </div>
                ) : (
                  <>
                    <button className="btn ghost" onClick={() => void exportHtml()} disabled={pendingIntervals > 0} title="自包含 HTML：内联样式与图表，断网可看">
                      导出 HTML
                    </button>
                    {pdfBlocked ? (
                      <button
                        className="btn ghost"
                        onClick={previewPdf}
                        disabled={pendingIntervals > 0 || pdfPreviewBusy}
                        title={`当前有 ${pdfChartCount} 个图表；先预览前 3 页，再决定是否生成完整图片 PDF`}
                      >
                        {pdfPreviewBusy ? '生成预览…' : '预览 PDF'}
                      </button>
                    ) : (
                      <button className="btn ghost" onClick={exportPdf} disabled={pendingIntervals > 0} title="图片版 PDF，文字不可选中；需要可选中文字请用打印">
                        下载 PDF
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            {pdfBlocked && (
              <p className="alert report-pending">
                当前报告有 {pdfChartCount} 个图表，图片版 PDF 较大；可先预览前 3 页，确认后再生成完整 PDF，或直接使用打印 / HTML。
              </p>
            )}
            {pdfPreviewError && <p className="alert">{pdfPreviewError}</p>}
            {pendingIntervals > 0 && <p className="alert report-pending">还有 {pendingIntervals} 处 95% 区间在后台计算，算完后才能打印或导出。</p>}
            <Report dataset={analysis} stats={stats} findings={findings} title={title} aiResults={aiResults} comparison={comparison} correlation={corr} reliabilities={reliabilities} rows={baseRows} cleaning={cleaning} pro={pro} extras={extras} diagnostics={diagnostics} eagerCharts={eagerReportCharts} />
          </div>
        ) : (
          <Home
            onLoad={load}
            onLoadMany={loadMany}
            onDemo={loadDemo}
            resumeTitle={dataset ? title : undefined}
            onResume={() => go('workspace')}
            snapshot={
              !dataset && snapshot
                ? {
                    title: snapshot.title || snapshot.dataset.fileName,
                    fileName: snapshot.dataset.fileName,
                    savedAt: formatDateTime(new Date(snapshot.savedAt).toISOString()),
                  }
                : null
            }
            onRestoreSnapshot={restoreSnapshot}
            onDiscardSnapshot={clearRetained}
          />
        )}
      </ErrorBoundary>

      {retainOpen && (
        <Modal title="本机保留" onClose={() => setRetainOpen(false)}>
          <div className="retain-form">
            <label className="retain-choice">
              <input type="checkbox" checked={retain} onChange={(e) => changeRetain(e.target.checked)} />
              <span>在浏览器中保留本次分析</span>
            </label>
            <p className="hint">
              默认关闭。开启后会把问卷原始数据、题型调整、清洗规则、维度得分、AI 归纳结果和专业模式设置写入本机 IndexedDB，24 小时后失效；过期副本会在下次打开时清除。不保存 API Key；共用电脑上请用完点「清除本机副本」。
            </p>
            {snapshot ? (
              <p className="retain-status">
                上次保存：{formatDateTime(new Date(snapshot.savedAt).toISOString())} · {snapshot.dataset.fileName}
              </p>
            ) : retain ? (
              <p className="retain-status">{dataset ? '正在保存本机副本…' : '载入文件后自动保存。'}</p>
            ) : null}
            {retainError && <p className="alert">{retainError}</p>}
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={clearRetained} disabled={!snapshot && !retain}>
                清除本机副本
              </button>
              <button type="button" className="btn primary" onClick={() => setRetainOpen(false)}>
                完成
              </button>
            </div>
          </div>
        </Modal>
      )}

      {proOpen && (
        <Modal title="专业模式" wide onClose={() => setProOpen(false)}>
          <ProModePanel pro={pro} onChange={setPro} bare />
        </Modal>
      )}

      {printOpen && (
        <Modal title="打印 / 另存为 PDF" onClose={() => setPrintOpen(false)}>
          <div className="ai-form">
            <p className="hint">
              在打印对话框里把目标选成「另存为 PDF」，勾选「背景图形」以保留底色，页边距用默认值即可。这条路径输出的是矢量 PDF，文字可以选中、文件更小；一键「下载 PDF」是图片版。
            </p>
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setPrintOpen(false)}>
                取消
              </button>
              <button type="button" className="btn primary" onClick={startPrint}>
                继续打印
              </button>
            </div>
          </div>
        </Modal>
      )}

      {pdfPreview && (
        <Modal title="PDF 预览 · 前 3 页" wide onClose={() => setPdfPreview(null)}>
          <div className="ai-form">
            <p className="hint">这里是图片版 PDF 的前 3 页预览。完整报告仍建议用「打印 / 另存为 PDF」或导出 HTML。</p>
            <div className="pdf-preview">
              {pdfPreview.map((src, i) => <img key={i} src={src} alt={`PDF 预览第 ${i + 1} 页`} />)}
            </div>
            {pdfPreviewError && <p className="alert">{pdfPreviewError}</p>}
            <div className="modal-actions">
              <button type="button" className="btn ghost" onClick={() => setPdfPreview(null)}>
                关闭
              </button>
              {pdfBlocked && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    setPdfPreview(null);
                    void exportPdf();
                  }}
                >
                  继续生成完整 PDF
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {aiOpen && (
        <Modal title="模型设置" onClose={() => setAiOpen(false)}>
          <AISettings
            initial={currentConfig()}
            onClose={() => setAiOpen(false)}
            onSave={() => setHasKey(loadKey() !== '')}
          />
        </Modal>
      )}

      {cleaningOpen && dataset && (
        <Modal title="数据清洗" wide onClose={() => setCleaningOpen(false)}>
          <CleaningPanel dataset={dataset} onClose={() => setCleaningOpen(false)} onApply={applyCleaning} />
        </Modal>
      )}
    </>
  );
}
