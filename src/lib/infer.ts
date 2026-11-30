import type { MissingCandidate, Question, QuestionGroup, QuestionType } from '../types.ts';
import { cleanTitle, isAnswer } from './text.ts';

const META = /^(?:序号|编号|问卷编号|答卷编号|id|no|num|index|uuid|guid|开始(?:答题|答卷|填写)?(?:时间|日期)|结束(?:答题|答卷|填写)?(?:时间|日期)|完成(?:时间|日期)|提交(?:答卷)?(?:时间|日期)|(?:答题|答卷|填写|作答)(?:时间|日期|时长)|提交时间戳|时间戳|所用时间|用时|耗时|来源|来源渠道|来源详情|来自ip|ip地址|ip|ua|user.?agent|referrer|浏览器|操作系统|设备|设备类型|终端|地理位置.*|姓名|名字|学号|工号|手机(?:号|号码)?|电话|邮箱|e-?mail|微信|openid|用户名|用户id|uid|语言|清洗数据结果|清洗数据.*|智能清洗.*|无效概率|自定义字段)$/i;

const MULTI_HINT = /多选|任选|multiple\s*choice|select\s+all|choose\s+all/i;
const SINGLE_HINT = /单选|单选题|single\s*choice|choose\s+one/i;
const SCALE_MARK = /[（(【\[]\s*(?:量表题?|评分题?|打分题?|nps|scale|rating)\s*[）)】\]]|量表题$/i;
const SCALE_HINT = /1\s*[-–—~至到]\s*\d+\s*分|量表|评分|打分|满意度|(?:同意|认同|愿意|了解|符合|支持|接受)程度|非常不同意|nps|\bscale\b|\brating\b|\bsatisfaction\b|\blikert\b/i;
const NUMERIC_HINT = /金额|费用|价格|多少钱|多少元|支付|年龄|时长|小时|分钟|天数|次数|收入|工资|薪资|身高|体重|距离|人数|数量|分数|总分|得分|cc|排量|\bage\b|\byears?\b|\bhours?\b|\bminutes?\b|\bamount\b|\bincome\b|\bprice\b|\bscore\b|\bdistance\b|\bheight\b|\bweight\b/i;
const OPEN_HINT = /建议|原因|为何|为什么|什么问题|问题是什么|什么建议|期待|期望|看法|意见|想法|评价|说明|描述|谈谈|留言|补充|理由|感受|吐槽|访谈|想一想|写一写|请输入|请填写|请说明|简述|简要|怎么|如何|哪些|请列举|请具体/;
const STRONG_OPEN = /建议|原因|为何|为什么|什么问题|问题是什么|什么建议|期待|期望|看法|意见|想法|评价|说明|描述|谈谈|留言|补充|理由|感受|吐槽|访谈|想一想|写一写|请说明|简述|简要|怎么|如何/;

// 题干像开放题、但值可能很短（例如一句建议只有几个字）。不能只靠 distinct > 20 判断。
const OPEN_INTENT = /建议|意见|改进|原因|为何|为什么|期望|期待|看法|意见|想法|描述|说明|补充|其他.*注明|感受|吐槽|什么|哪些|如何|怎么|comment|comments|feedback|suggest|additional|anything else|please describe|please explain/i;
// 常见的名义型单选，避免被 OPEN_INTENT 里的「什么/哪些」带到开放题。
const NOMINAL_HINT = /性别|年级|学历|城市|地区|专业|职业|部门|渠道|类型|是否|有没有|哪一|哪个|哪款|哪种|品牌|平台|来源|身份|婚姻|户口|民族|\b(?:grade|year|class|gender|sex|city|region|major|job|department|channel|type|brand|platform|source|level)\b/i;

const MULTI_SEP = /[;；|┋]/;

// 自定义分隔符按字面匹配，不把用户的 `|` 当成正则元字符。
function multiSeparatorRegex(separator?: string) {
  const trimmed = separator?.trim();
  if (!trimmed) return MULTI_SEP;
  return new RegExp(trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}

const OTHER_NOTE = /^(.*?)\s*[〖\[［]([^〖〗\[\]［］]*)[〗\]］]\s*$/;

const SPLIT_STEM = /^(第\s*\d+\s*题)\s*[(（](.+)[)）]\s*$/;
const BRACKET_STEM = /^(.+?)\s*[\[【]([^\[\]【】]+)[\]】]\s*$/;
const GROUP_MARKERS = new Set(['单选', '多选', '量表', '填空', '简答', '开放', '评分', '打分', '排序']);

// 常见文本量表按固定分值计分，保证同一份问卷的不同题可比。
const LIKERT: Record<string, number> = {
  完全不符合: 1, 非常不符合: 1, 很不符合: 1,
  不符合: 2, 比较不符合: 2, 不太符合: 2, 有些不符合: 2,
  一般: 3, 一般般: 3, 中立: 3, 不确定: 3, 说不好: 3,
  比较符合: 4, 有些符合: 4, 基本符合: 4, 符合: 4,
  非常符合: 5, 完全符合: 5,
  非常不同意: 1, 很不同意: 1, 完全不同意: 1,
  不同意: 2, 比较不同意: 2, 不太同意: 2,
  同意: 4, 比较同意: 4, 非常同意: 5, 完全同意: 5,
  非常不满意: 1, 不满意: 2, 比较不满意: 2,
  满意: 4, 比较满意: 4, 非常满意: 5,
  完全不关注: 1, 不关注: 2, 比较不关注: 2,
  关注: 4, 比较关注: 4, 非常关注: 5,
  完全不愿意: 1, 不愿意: 2, 比较不愿意: 2,
  愿意: 4, 比较愿意: 4, 非常愿意: 5,
};

// 只用于「把这道题实际出现的标签排成 1..k」，不参与旧版 likertScore 的固定分值。
// 7 点量表的中间档位有独立位置；4 点/5 点会在各自题目内重新线性映射。
const LIKERT_ORDER: Record<string, number> = {
  完全不同意: 1, 非常不同意: 1, 很不同意: 1,
  不同意: 2, 比较不同意: 2, 不太同意: 2, 有些不同意: 2,
  有点不同意: 3, 稍微不同意: 3, 略微不同意: 3,
  一般: 4, 一般般: 4, 中立: 4, 不确定: 4, 说不好: 4,
  有点同意: 5, 稍微同意: 5, 略微同意: 5,
  同意: 6, 比较同意: 6, 基本同意: 6, 有些同意: 6,
  非常同意: 7, 完全同意: 7,
  完全不符合: 1, 非常不符合: 1, 很不符合: 1,
  不符合: 2, 比较不符合: 2, 不太符合: 2, 有些不符合: 2,
  有点不符合: 3, 稍微不符合: 3, 略微不符合: 3,
  有点符合: 5, 稍微符合: 5, 略微符合: 5,
  比较符合: 5, 基本符合: 6, 符合: 6,
  非常符合: 7, 完全符合: 7,
  非常不满意: 1, 不满意: 2, 比较不满意: 2, 有点不满意: 3,
  满意: 6, 比较满意: 6, 有点满意: 5, 非常满意: 7,
  完全不关注: 1, 不关注: 2, 比较不关注: 2, 有点不关注: 3,
  关注: 6, 比较关注: 6, 有点关注: 5, 非常关注: 7,
  完全不愿意: 1, 不愿意: 2, 比较不愿意: 2, 有点不愿意: 3,
  愿意: 6, 比较愿意: 6, 有点愿意: 5, 非常愿意: 7,
};

export function splitMultiDetailed(value: string, separator?: string): { name: string; note?: string }[] {
  const seen = new Set<string>();
  const out: { name: string; note?: string }[] = [];
  for (const raw of value.split(multiSeparatorRegex(separator)).map((s) => s.trim())) {
    if (raw === '') continue;
    const m = OTHER_NOTE.exec(raw);
    const name = (m ? m[1] : raw).trim() || raw;
    if (seen.has(name)) continue;
    seen.add(name);
    const note = m?.[2].trim();
    out.push(note ? { name, note } : { name });
  }
  return out;
}

export function splitMulti(value: string, separator?: string) {
  return splitMultiDetailed(value, separator).map((x) => x.name);
}

function toNumber(v: string) {
  const s = v.replace(/[,，\s]/g, '').replace(/元|小时|分钟|次|岁|人|斤|km|cm|kg|%$/i, '');
  if (s === '' || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
  return Number(s);
}

export function numericValues(values: string[]) {
  return values.map(toNumber).filter((n) => Number.isFinite(n));
}

export function likertScore(label: string): number | null {
  return LIKERT[label.trim()] ?? null;
}

export function likertOrder(label: string): number | null {
  return LIKERT_ORDER[label.trim()] ?? null;
}

// 把一列实际出现的文本档位按语义顺序压成 1..k；未知标签返回 null。
export function likertRanks(values: (string | undefined)[]): Map<string, number> | null {
  const labels = [...new Set(values.map((v) => (v ?? '').trim()).filter((v) => v !== ''))];
  if (labels.length < 2) return null;
  const ordered = labels.map((label) => ({ label, order: likertOrder(label) }));
  if (ordered.some((x) => x.order === null)) return null;
  ordered.sort((a, b) => (a.order as number) - (b.order as number));
  return new Map(ordered.map((x, i) => [x.label, i + 1]));
}

export function isLikert(values: string[]) {
  const distinct = [...new Set(values)];
  if (distinct.length < 3 || distinct.length > 7) return false;
  const orders = distinct.map(likertOrder);
  return orders.every((s) => s !== null) && new Set(orders).size >= 3;
}

// 表头形如「第6题(运动)」或「题干[子项]」时返回题组题干和子项名。
export function splitStem(header: string): { stem: string; sub: string } | null {
  const raw = header.trim();
  const m = SPLIT_STEM.exec(raw);
  if (m) return { stem: m[1].replace(/\s+/g, ''), sub: m[2].trim() };
  const b = BRACKET_STEM.exec(raw);
  if (b) return { stem: b[1].trim(), sub: b[2].trim() };
  return null;
}

function codeLike(nums: number[]) {
  if (nums.length === 0) return false;
  if (!nums.every((n) => Number.isInteger(n))) return false;
  const distinct = new Set(nums);
  return distinct.size >= 2 && Math.min(...nums) >= 1 && Math.max(...nums) <= 10;
}

// 多选题导出的文本列（A;B;D）与带分号的开放回答长得很像。
// 只有拆出来的片段短、且反复出现少数几个相同选项时，才按多选处理。
function multiLike(valid: string[]) {
  if (valid.length < 5) return false;
  const withSep = valid.filter((v) => MULTI_SEP.test(v));
  if (withSep.length / valid.length < 0.3) return false;
  const parts = valid.flatMap((v) => splitMulti(v));
  if (parts.length === 0) return false;
  const distinct = new Set(parts);
  if (distinct.size > 30) return false;
  const avgLen = parts.reduce((s, p) => s + p.length, 0) / parts.length;
  return avgLen <= 20 && distinct.size / parts.length <= 0.6;
}

export function inferType(rawTitle: string, values: string[], opts: { grouped?: boolean } = {}): QuestionType {
  const raw = rawTitle.trim();
  const title = cleanTitle(raw);
  const valid = values.filter(isAnswer);
  const distinct = new Set(valid);
  const nums = numericValues(valid);
  const numericRatio = valid.length === 0 ? 0 : nums.length / valid.length;
  const avgLen = valid.length === 0 ? 0 : valid.reduce((s, v) => s + v.length, 0) / valid.length;
  const repeat = valid.length === 0 ? 0 : distinct.size / valid.length;

  if (META.test(raw) || META.test(title)) return 'meta';
  if (valid.length === 0) return MULTI_HINT.test(raw) || MULTI_HINT.test(title) ? 'multi' : 'single';

  // 表头写明的题型优先于按取值猜测。
  if (MULTI_HINT.test(raw) || MULTI_HINT.test(title)) return 'multi';
  if (SCALE_MARK.test(raw) || SCALE_MARK.test(title)) return 'scale';

  if (isLikert(valid)) return 'scale';
  // 「单选」标记只压过关键词、分隔符这类猜测；档位本身就是量表时仍按量表算。
  if (SINGLE_HINT.test(raw) || SINGLE_HINT.test(title)) return 'single';
  if (STRONG_OPEN.test(title) && (distinct.size > 20 || avgLen >= 4)) return 'open';
  if (multiLike(valid)) return 'multi';
  if (OPEN_HINT.test(title) && (distinct.size > 20 || avgLen >= 4)) return 'open';

  if (SCALE_HINT.test(title)) return 'scale';

  // 按选项序号导出的数据用 1..10 的整数代表选项，不是量表分数。
  const coded = numericRatio === 1 && codeLike(nums);
  if (coded && opts.grouped) return 'scale';
  if (coded) return 'single';

  if (numericRatio >= 0.9 && (NUMERIC_HINT.test(title) || distinct.size > 12)) return 'numeric';

  // 题干明显在问建议/原因/描述，且几乎每条回答都不一样：即使很短也按开放题。
  if (OPEN_INTENT.test(title) && !NOMINAL_HINT.test(title)) {
    const repeat = valid.length === 0 ? 0 : distinct.size / valid.length;
    if (repeat >= 0.8 && avgLen >= 2) return 'open';
  }

  // 选项很少或反复出现同一批短标签时是选择题，不是开放题。
  if (distinct.size <= 10) return 'single';
  if (avgLen < 6 && repeat < 0.5) return 'single';
  if (distinct.size > 20 || avgLen >= 15) return 'open';
  return repeat < 0.5 ? 'single' : 'open';
}

function splitMultiHeader(header: string) {
  return /（多选）$/.test(header) || /\(多选\)$/.test(header);
}

export function inferQuestions(headers: string[], rows: Record<string, string>[]): { questions: Question[]; groups: QuestionGroup[] } {
  const stems = new Map<string, string[]>();
  for (const h of headers) {
    if (splitMultiHeader(h)) continue;
    const s = splitStem(h);
    if (!s || GROUP_MARKERS.has(s.sub)) continue;
    stems.set(s.stem, [...(stems.get(s.stem) ?? []), h]);
  }

  const groupOf = new Map<string, string>();
  const groups: QuestionGroup[] = [];
  for (const [stem, members] of stems) {
    if (members.length < 2) continue;
    const id = `g:${stem}`;
    groups.push({ id, title: cleanTitle(stem) || stem, questionIds: members });
    for (const h of members) groupOf.set(h, id);
  }

  const questions: Question[] = headers.map((h) => {
    const groupId = groupOf.get(h);
    const sub = groupId ? splitStem(h)?.sub : undefined;
    const stem = groupId ? groups.find((g) => g.id === groupId)?.title : undefined;
    const type = inferType(h, rows.map((r) => r[h]), { grouped: !!groupId });
    return {
      id: h,
      rawTitle: h,
      title: sub ? (stem ? `${stem} · ${sub}` : sub) : cleanTitle(h),
      subTitle: sub,
      type,
      included: type !== 'meta',
      ...(groupId ? { groupId } : {}),
    };
  });
  promoteNumericBattery(questions, rows);
  for (const q of questions) q.inferredType = q.type;
  return { questions, groups };
}

// 公开问卷导出常把未作答写成 0 或 -1。这里只检测候选，不直接改 rows：
// 同一个连续题块里 1..K 完整、0/-1 很少出现时，提示用户确认。
// 是否真的是未答码必须由用户决定，因为 0 也可能是有意义的量表端点。
// 只用于生成“候选”，不是自动清洗规则；最终由用户在数据页确认。
export const MISSING_CANDIDATE_POLICY = {
  minColumns: 3,
  maxOutlierShare: 0.02,
  // 4–10 个正向档位都可能是有意义的量表；这里只判断“是否值得提示”，不替用户决定。
  minScalePoints: 4,
  maxScalePoints: 10,
} as const;

function batteryColumn(values: string[]): { max: number; outliers: number; codes: string[] } | null {
  if (values.length === 0) return null;
  const nums: number[] = [];
  for (const raw of values) {
    const s = raw.trim();
    if (!/^[+-]?\d+$/.test(s)) return null;
    nums.push(Number(s));
  }
  const max = Math.max(...nums);
  if (max < MISSING_CANDIDATE_POLICY.minScalePoints || max > MISSING_CANDIDATE_POLICY.maxScalePoints) return null;
  if (nums.some((n) => n < -1 || n > max)) return null;
  for (let n = 1; n <= max; n++) if (!nums.includes(n)) return null;
  const codes = ['-1', '0'].filter((code) => nums.includes(Number(code)));
  const outliers = nums.filter((n) => n === 0 || n === -1).length;
  if (outliers / nums.length > MISSING_CANDIDATE_POLICY.maxOutlierShare) return null;
  return { max, outliers, codes };
}

export function detectBatteryMissing(headers: string[], rows: Record<string, string>[]): MissingCandidate[] {
  const candidates = headers.map((header) => {
    const info = batteryColumn(rows.map((r) => r[header] ?? '').filter(isAnswer));
    return info ? { header, ...info } : null;
  });
  const out: MissingCandidate[] = [];
  let run: { header: string; max: number; outliers: number; codes: string[] }[] = [];
  const flush = () => {
    if (run.length >= MISSING_CANDIDATE_POLICY.minColumns) {
      const codes = [...new Set(run.flatMap((x) => x.codes))].sort();
      if (codes.length > 0) {
        const ids = run.map((x) => x.header);
        const first = ids[0];
        const last = ids[ids.length - 1];
        const totalOutliers = run.reduce((s, x) => s + x.outliers, 0);
        out.push({
          id: `missing:${first}:${ids.length}`,
          questionIds: ids,
          codes,
          evidence: [
            `连续 ${run.length} 列 ${first}–${last}`,
            `分值范围 1–${run[0].max}`,
            `${codes.join('/')} 共 ${totalOutliers} 个（${(100 * totalOutliers / (rows.length * run.length)).toFixed(2)}%）`,
          ],
        });
      }
    }
    run = [];
  };
  for (const c of candidates) {
    if (!c) {
      flush();
      continue;
    }
    if (run.length > 0 && run[0].max !== c.max) flush();
    run.push(c);
  }
  flush();
  return out;
}

function blankMissing(rows: Record<string, string>[], questionIds: string[], codes: string[]): Record<string, string>[] {
  const codeSet = new Set(codes);
  const idSet = new Set(questionIds);
  return rows.map((row) => {
    let changed = false;
    const next = { ...row };
    for (const id of idSet) {
      if (codeSet.has((next[id] ?? '').trim())) {
        next[id] = '';
        changed = true;
      }
    }
    return changed ? next : row;
  });
}

export function applyMissingCandidate(rows: Record<string, string>[], candidate: MissingCandidate): Record<string, string>[] {
  return blankMissing(rows, candidate.questionIds, candidate.codes);
}

// 数字编码的 1–5 量表：单独一列时与「按选项序号导出」的选择题无法区分，
// 只有同一段连续列里出现三列以上、取值范围相同的整数题，才像一套量表；
// 中间被名义题、文本题或显式单选隔开的列不合并，避免跨章节误提升。
// 显式写了「单选」或题干是常见名义变量的列不提升。
function promoteNumericBattery(questions: Question[], rows: Record<string, string>[]) {
  const eligible = (q: Question) => {
    if (q.type !== 'single' || SINGLE_HINT.test(q.rawTitle) || NOMINAL_HINT.test(q.title)) return false;
    const values = rows.map((r) => r[q.id]).filter(isAnswer);
    if (values.length === 0) return false;
    const nums = numericValues(values);
    if (nums.length !== values.length || !nums.every((n) => Number.isInteger(n))) return false;
    const distinct = new Set(nums);
    return distinct.size >= 3 && Math.min(...nums) >= 1 && Math.max(...nums) <= 5;
  };

  let run: Question[] = [];
  const flush = () => {
    if (run.length >= 3) for (const q of run) q.type = 'scale';
    run = [];
  };
  for (const q of questions) {
    if (eligible(q)) run.push(q);
    else flush();
  }
  flush();
}
