export type QuestionType = 'single' | 'multi' | 'scale' | 'numeric' | 'open' | 'meta';

export const QUESTION_TYPES: QuestionType[] = ['single', 'multi', 'scale', 'numeric', 'open', 'meta'];

export const TYPE_LABELS: Record<QuestionType, string> = {
  single: '单选',
  multi: '多选',
  scale: '量表',
  numeric: '数值',
  open: '开放题',
  meta: '元数据',
};

export type SchemaSource = 'platform' | 'header' | 'structure' | 'value' | 'user';
export type SchemaConfidence = 'high' | 'medium' | 'low';

export interface ColumnSchema {
  source: SchemaSource;
  confidence: SchemaConfidence;
  evidence: string[];
  // 用户改过题型时置为 true，之后自动推断不再覆盖。
  confirmed?: boolean;
  // 低置信时建议的题型。
  suggested?: QuestionType;
}

export interface DatasetFormat {
  id: string;
  label: string;
  missingTokens: string[];
  notes: string[];
}

// 导入时检测到的疑似未答码。只作为候选，确认前不修改 rows。
export interface MissingCandidate {
  id: string;
  questionIds: string[];
  codes: string[];
  evidence: string[];
}

export interface Question {
  id: string;
  title: string;
  rawTitle: string;
  type: QuestionType;
  included: boolean;
  groupId?: string;
  subTitle?: string;
  schema?: ColumnSchema;
  // 反向计分题：只影响题组的信度计算，各题自己的统计照旧按原始作答。
  reversed?: boolean;
  // 这一列按缺失处理的原始值；只影响分析投影，不改 rawRows。
  missingCodes?: string[];
  // 原始值到显示标签的映射；数组顺序就是展示/量表的顺序。
  valueLabels?: { value: string; label: string }[];
  // 多选分隔符；空表示自动识别常用分隔符。
  multiSeparator?: string;
  // 首次导入时的自动题型；用户改题型后保留，用于数据页/报告的差异说明。
  inferredType?: QuestionType;
  // 派生题目：由题组的子项算出来，不对应文件里的列。
  derived?: { kind: 'score'; groupId: string };
}

export interface QuestionGroup {
  id: string;
  title: string;
  questionIds: string[];
}

export type RuleType = 'duration' | 'straightline' | 'screening' | 'completion' | 'contradiction';

// exclude：命中即剔除；flag：只标记，是否计入分析由 Cleaning.includeFlagged 决定。
export type RuleMode = 'exclude' | 'flag';

export type CleaningRule =
  | { id: string; type: 'duration'; maxSeconds: number; mode: RuleMode }
  | { id: string; type: 'straightline'; groupId: string; mode: RuleMode }
  | { id: string; type: 'screening'; questionId: string; option: string; mode: RuleMode }
  | { id: string; type: 'completion'; minPercent: number; mode: RuleMode }
  | { id: string; type: 'contradiction'; groupId: string; maxGap: number; mode: RuleMode };

export interface Cleaning {
  rules: CleaningRule[];
  includeFlagged: boolean;
  // 把这些取值当作缺失（常见 0/9/99）；平台常把未作答导出成某个编码。
  missingCodes?: string[];
  // 单份例外，键是数据行号：keep 留下被规则剔除的问卷，drop 手动剔除。
  overrides: Record<number, 'keep' | 'drop'>;
}

// 维度得分的缺失规则：complete 要求全部子项有作答；partial80 要求至少 80% 的子项有作答。
export type ScoreMissing = 'complete' | 'partial80';
// 维度得分的形式：均值（默认）、求和、z 分。
export type ScoreForm = 'mean' | 'sum' | 'z';

export interface Dataset {
  fileName: string;
  importedAt: string;
  encoding: string;
  sheet?: string;
  skippedRows: number;
  headers: string[];
  // 原始行：缺失码确认、语义调整不覆盖它；分析用 rows 是投影。
  rawRows?: Record<string, string>[];
  rows: Record<string, string>[];
  questions: Question[];
  groups: QuestionGroup[];
  format?: DatasetFormat;
  // 检测到但尚未确认的 0/-1 候选；确认后由 applyMissingCandidates 清除。
  missingCandidates?: MissingCandidate[];
  // Qualtrics：排除 Finished=0 的未完成答卷。
  excludeUnfinished?: boolean;
  // 没有清洗设置时不存在，所有问卷都计入分析。
  cleaning?: Cleaning;
  // 哪些题组生成了维度得分，以及各自的缺失规则；没有生成时不存在。
  scores?: Record<string, ScoreMissing>;
  // 各题组得分的形式；缺省即均值。
  scoreForms?: Record<string, ScoreForm>;
}

// 专业模式：报告页的开关，默认全关，所有分析回到默认口径；默认只在内存里，开启本机保留时随快照保存。
export type CorrectionMethod = 'holm' | 'bh';

export interface ProModeOptions {
  on: boolean;
  // 多重比较校正：null 表示不校正。
  correction: CorrectionMethod | null;
  effectSize: boolean;
  alphaCI: boolean;
  distribution: boolean;
  missingTable: boolean;
  apaTables: boolean;
  spearman: boolean;
  rankTest: boolean;
  scoreForms: boolean;
  factorCheck: boolean;
  // 2×2 卡方的 Yates 连续性校正（与 R/SPSS 默认一致）；默认关，保持 Pearson 口径。
  continuity: boolean;
}

export const PRO_MODE_OFF: ProModeOptions = {
  on: false,
  correction: null,
  effectSize: false,
  alphaCI: false,
  distribution: false,
  missingTable: false,
  apaTables: false,
  spearman: false,
  rankTest: false,
  scoreForms: false,
  factorCheck: false,
  continuity: false,
};

// 打开专业模式时的默认状态：A 档整套启用，B 档逐项自选。
export const PRO_MODE_ON: ProModeOptions = {
  ...PRO_MODE_OFF,
  on: true,
  correction: 'holm',
  effectSize: true,
  alphaCI: true,
  distribution: true,
  missingTable: true,
  apaTables: true,
};

export type Sentiment = 'positive' | 'neutral' | 'negative' | 'mixed';

export interface Theme {
  name: string;
  description: string;
  sentiment: Sentiment;
  count: number;
  quotes: string[];
}

export interface AIResult {
  summary: string;
  themes: Theme[];
  total: number;
  analyzed: number;
  sampled: boolean;
  model: string;
  createdAt: string;
}

export interface AIConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
}
