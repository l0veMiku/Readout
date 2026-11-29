import * as echarts from 'echarts/core';
import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { GridComponent, LegendComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import type { BarSeriesOption, LineSeriesOption, ScatterSeriesOption } from 'echarts/charts';
import type { GridComponentOption, LegendComponentOption, MarkLineComponentOption, TooltipComponentOption } from 'echarts/components';
import { escapeHtml, formatRange } from './text.ts';

echarts.use([BarChart, LineChart, ScatterChart, GridComponent, LegendComponent, TooltipComponent, MarkLineComponent, SVGRenderer]);

export type ChartOption = echarts.ComposeOption<
  BarSeriesOption | LineSeriesOption | ScatterSeriesOption | GridComponentOption | LegendComponentOption | TooltipComponentOption | MarkLineComponentOption
>;

export const GROUP_COLORS = ['#e4572e', '#2a7ae2', '#1f2933', '#8a6d3b', '#6b7280', '#5b7c99', '#b56b4a', '#9aa3ad'];

const HIGHLIGHT = '#e4572e';
const MUTED = '#d9dee4';
const AXIS = '#6b7280';
const GRID = '#e5e7eb';

export interface BarRow {
  name: string;
  count: number;
  pct: number;
  ci?: { lower: number; upper: number } | null;
}

const WHISKER = '#1f2933';
const NO_TIP = { silent: true, tooltip: { show: false }, emphasis: { disabled: true } } as const;

// 误差条是两段堆叠的细条：下限以下透明、区间段可见，占比标签贴在区间上限外侧。
// 区间是占比的区间，换算成与柱子相同的「人数」刻度（n × 占比）。
function whisker(data: BarRow[], horizontal: boolean): BarSeriesOption[] {
  const scale = (r: BarRow) => (r.ci && r.pct > 0 ? r.count / r.pct : 0);
  const lower = (r: BarRow) => scale(r) * (r.ci?.lower ?? 0);
  const upper = (r: BarRow) => scale(r) * ((r.ci?.upper ?? 0) - (r.ci?.lower ?? 0));
  return [
    {
      type: 'bar',
      stack: 'ci',
      ...NO_TIP,
      barWidth: 2,
      barGap: '-100%',
      data: data.map((r) => ({ value: lower(r), itemStyle: { color: 'transparent' } })),
    },
    {
      type: 'bar',
      stack: 'ci',
      ...NO_TIP,
      barWidth: 2,
      itemStyle: { color: WHISKER },
      label: {
        show: true,
        position: horizontal ? 'right' : 'top',
        color: '#4b5563',
        fontSize: 12,
        formatter: (p: { dataIndex: number }) => `${(data[p.dataIndex].pct * 100).toFixed(horizontal ? 1 : 0)}%`,
      },
      data: data.map((r) => ({ value: upper(r), label: { show: !!r.ci } })),
    },
  ];
}

const tooltip = (total: number): TooltipComponentOption => ({
  trigger: 'axis',
  axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(228, 87, 46, 0.07)' } },
  formatter: (params) => {
    const list = Array.isArray(params) ? params : [params];
    const p = list.find((x) => (x.data as { pct?: number }).pct !== undefined) ?? list[0];
    const row = p.data as { value: number; pct?: number };
    const pct = row.pct !== undefined ? `${(row.pct * 100).toFixed(1)}%` : `${((row.value / total) * 100).toFixed(1)}%`;
    return `${escapeHtml(p.name)}<br/>人数 <b>${row.value}</b> · 占比 <b>${pct}</b>`;
  },
});

// 高基数单选题（如国家/城市）不把整页拉成几屏：只画前 max−1 项，其余合并成「其他 n 项」。
// 合并项没有可加的置信区间，ci 置空；表格仍保留全部选项。
export function capBars(rows: BarRow[], max = 12): { rows: BarRow[]; omitted: number } {
  if (rows.length <= max) return { rows, omitted: 0 };
  const head = rows.slice(0, max - 1);
  const tail = rows.slice(max - 1);
  const count = tail.reduce((s, r) => s + r.count, 0);
  const pct = tail.reduce((s, r) => s + r.pct, 0);
  return { rows: [...head, { name: `其他 ${tail.length} 项`, count, pct, ci: null }], omitted: tail.length };
}

export function horizontalBars(rows: BarRow[]): { option: ChartOption; height: number } {
  const data = [...rows].reverse();
  const top = Math.max(0, ...rows.map((r) => (r.ci && r.pct > 0 ? (r.count / r.pct) * r.ci.upper : r.count)));
  return {
    height: rows.length * 30 + 40,
    option: {
      grid: { left: 4, right: 56, top: 6, bottom: 6, containLabel: true },
      tooltip: tooltip(rows.reduce((s, r) => s + r.count, 0)),
      xAxis: { type: 'value', show: false, max: top * 1.12 },
      // 数据倒序后第一项落在最上方，即人数最多的选项在最上面。
      yAxis: {
        type: 'category',
        data: data.map((r) => r.name),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#1f2933', fontSize: 13, width: 180, overflow: 'truncate' },
      },
      series: [
        {
          type: 'bar',
          data: data.map((r, i) => ({
            value: r.count,
            pct: r.pct,
            itemStyle: { color: i === data.length - 1 ? HIGHLIGHT : MUTED, borderRadius: 0 },
          })),
          barMaxWidth: 22,
        },
        ...whisker(data, true),
      ],
    },
  };
}

// 量表档位不一定从 1 开始（如 0–10 分），均值线要按档位数值换算成类目坐标。
function meanLineIndex(rows: BarRow[], mean: number) {
  const xs = rows.map((r) => Number(r.name));
  if (xs.length < 2 || xs.some((x) => !Number.isFinite(x))) return mean - 1;
  const step = xs[1] - xs[0];
  if (step <= 0) return mean - 1;
  const even = xs.every((x, i) => Math.abs(x - (xs[0] + i * step)) < 1e-9);
  return even ? (mean - xs[0]) / step : mean - 1;
}

export function verticalBars(rows: BarRow[], opts: { mean?: number | null; rotate?: boolean } = {}): { option: ChartOption; height: number } {
  const mean = opts.mean ?? null;
  const meanIndex = mean === null ? null : meanLineIndex(rows, mean);
  // 量表图突出最高档，直方图突出最高的分箱。
  const highlight = mean != null ? rows.length - 1 : rows.reduce((best, r, i) => (r.count > rows[best].count ? i : best), 0);
  return {
    height: 250,
    option: {
      grid: { left: 8, right: 8, top: 36, bottom: opts.rotate ? 44 : 24, containLabel: true },
      tooltip: tooltip(rows.reduce((s, r) => s + r.count, 0)),
      xAxis: {
        type: 'category',
        data: rows.map((r) => r.name),
        axisLine: { lineStyle: { color: AXIS } },
        axisTick: { show: false },
        axisLabel: { color: '#1f2933', fontSize: 12, rotate: opts.rotate ? 30 : 0, interval: 0 },
      },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: GRID } }, axisLabel: { color: AXIS } },
      series: [
        {
          type: 'bar',
          data: rows.map((r, i) => ({
            value: r.count,
            pct: r.pct,
            itemStyle: { color: i === highlight ? HIGHLIGHT : MUTED, borderRadius: 0 },
            label: { show: !r.ci },
          })),
          barMaxWidth: 46,
          label: { show: true, position: 'top', color: '#4b5563', fontSize: 12, formatter: (p) => `${((p.data as BarRow).pct * 100).toFixed(0)}%` },
          markLine: meanIndex === null
            ? undefined
            : {
                silent: true,
                symbol: 'none',
                lineStyle: { color: '#e4572e', type: 'dashed', width: 1.5 },
                label: { color: '#e4572e', fontSize: 12, rotate: 0, position: 'end', distance: 13, formatter: `均值 ${mean!.toFixed(2)}` },
                data: [{ xAxis: meanIndex }],
              },
        },
        ...whisker(rows, false),
      ],
    },
  };
}

export function meanIntervals(rows: { name: string; value: number; ci: { lower: number; upper: number } | null }[]): { option: ChartOption; height: number } {
  const points = rows.map((r, i) => ({ row: i, value: r.value, lower: r.ci?.lower ?? null, upper: r.ci?.upper ?? null }));
  return dotIntervals([{ name: '均值', points }], rows.map((r) => r.name), false);
}

// 多组均值对比：组放在类目轴上，保证每一行都有标签；均值用点，区间用短横线。
export function meanBars(rows: { name: string; value: number; ci: { lower: number; upper: number } | null }[]): { option: ChartOption; height: number } {
  const names = rows.map((r) => r.name);
  const lows = rows.map((r) => (r.ci ? r.ci.lower : r.value));
  const highs = rows.map((r) => (r.ci ? r.ci.upper : r.value));
  const lo = Math.min(...lows);
  const hi = Math.max(...highs);
  const pad = Math.max(0.2, (hi - lo) * 0.08);
  return {
    height: rows.length * 36 + 40,
    option: {
      grid: { left: 4, right: 32, top: 8, bottom: 24, containLabel: true },
      tooltip: {
        trigger: 'item',
        formatter: (p) => {
          const item = p as unknown as { data: { value: [number, string] } };
          const [value, name] = item.data.value;
          const row = rows.find((r) => r.name === name);
          const ci = row?.ci ? `<br/>95% 区间 ${formatNum(row.ci.lower)}–${formatNum(row.ci.upper)}` : '';
          return `${escapeHtml(name)}<br/>均值 <b>${formatNum(value)}</b>${ci}`;
        },
      },
      xAxis: { type: 'value', min: lo - pad, max: hi + pad, axisLabel: { color: AXIS }, splitLine: { lineStyle: { color: GRID } } },
      yAxis: {
        type: 'category',
        data: names,
        inverse: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#1f2933', fontSize: 12, interval: 0, width: 180, overflow: 'truncate' },
      },
      series: [
        {
          type: 'scatter' as const,
          symbolSize: 8,
          itemStyle: { color: HIGHLIGHT },
          data: rows.map((r) => ({ value: [r.value, r.name] })),
        },
        ...rows.flatMap((r) =>
          r.ci
            ? [
                {
                  type: 'line' as const,
                  data: [
                    [r.ci.lower, r.name],
                    [r.ci.upper, r.name],
                  ],
                  symbol: 'none',
                  lineStyle: { color: '#9aa3ad', width: 1.5, type: 'dashed' as const },
                  silent: true,
                },
              ]
            : [],
        ),
      ],
    },
  };
}

function formatNum(x: number) {
  return String(Math.round(x * 100) / 100);
}

export interface DotPoint {
  row: number;
  value: number;
  lower: number | null;
  upper: number | null;
}

export interface DotSeries {
  name: string;
  points: DotPoint[];
}

// 把带 6% 余量的上限收成整齐刻度，避免坐标轴末端出现 4.876937424804657 这类标签。
function niceCeil(x: number) {
  const step = x <= 10 ? 1 : x <= 50 ? 5 : x <= 200 ? 10 : 50;
  return Math.ceil(x / step) * step;
}

// 分组不只靠颜色区分：每组一套点形状 + 区间线型，灰度打印或色觉受限时也能对上图例。
const SYMBOLS = ['circle', 'rect', 'triangle', 'diamond', 'roundRect', 'pin', 'arrow', 'circle'] as const;
const DASHES: (number[] | undefined)[] = [undefined, [6, 4], [2, 3], [10, 3, 2, 3], [1, 3], [8, 5], [4, 2, 1, 2], [12, 4]];

// 「点 + 区间」图：每个选项一行，每组一个点，点两侧的横线是 95% 区间。
export function dotIntervals(series: DotSeries[], rowLabels: string[], pct: boolean): { option: ChartOption; height: number } {
  const step = series.length > 1 ? Math.min(0.3, 0.9 / series.length) : 0;
  const offset = (g: number) => ((series.length - 1) / 2 - g) * step;
  const fmt = (v: number) => (pct ? `${(v * 100).toFixed(1)}%` : v.toFixed(2));
  const tops = series.flatMap((s) => s.points.map((p) => p.upper ?? p.value));
  // 组多时每行留高一点，给错位的点/区间留出空间；边距只按实际出现的元素预留。
  const rowH = series.length >= 5 ? 84 : series.length >= 3 ? 64 : 46;
  return {
    height: rowLabels.length * rowH + (series.length > 1 ? 32 : 10),
    option: {
      grid: { left: 4, right: 16, top: series.length > 1 ? 26 : 8, bottom: 6, containLabel: true },
      legend: {
        show: series.length > 1,
        top: 0,
        left: 8,
        itemWidth: 12,
        itemHeight: 12,
        itemGap: 14,
        data: series.map((s, g) => ({ name: s.name, icon: SYMBOLS[g % SYMBOLS.length] })),
        textStyle: { color: '#1f2933', fontSize: 12.5 },
      },
      tooltip: {
        trigger: 'item',
        formatter: (p) => {
          const d = p as unknown as { data: { point: DotPoint; group: string; name: string } };
          const ci =
            d.data.point.lower === null || d.data.point.upper === null
              ? '区间无法计算'
              : `95% 区间 ${formatRange(d.data.point.lower, d.data.point.upper, fmt)}`;
          return `${escapeHtml(d.data.group)} · ${escapeHtml(d.data.name)}<br/>${fmt(d.data.point.value)}<br/>${ci}`;
        },
      },
      xAxis: {
        type: 'value',
        min: pct ? 0 : (v: { min: number }) => Math.min(v.min, 0),
        max: pct ? 1 : (v: { max: number }) => niceCeil(Math.max(...tops, v.max) * 1.06),
        splitLine: { lineStyle: { color: GRID } },
        splitNumber: 5,
        axisLabel: { color: AXIS, margin: 8, formatter: (v: number) => (pct ? `${Math.round(v * 100)}%` : String(Math.round(v * 100) / 100)) },
      },
      yAxis: {
        type: 'value',
        min: -0.5,
        max: rowLabels.length - 0.5,
        inverse: true,
        axisLabel: { color: '#1f2933', fontSize: 12, margin: 8, interval: 0, formatter: (v: number) => (Number.isInteger(v) ? (rowLabels[v] ?? '') : '') },
        axisTick: { show: false },
        splitLine: { show: false },
      },
      series: series.flatMap((s, g) => {
        const color = GROUP_COLORS[g % GROUP_COLORS.length];
        const symbol = SYMBOLS[g % SYMBOLS.length];
        const dash = DASHES[g % DASHES.length];
        const at = (p: DotPoint) => [p.value, p.row + offset(g)] as [number, number];
        return [
          {
            type: 'line',
            name: s.name,
            data: s.points.flatMap((p) => (p.lower === null || p.upper === null ? [] : [[p.lower, p.row + offset(g)], [p.upper, p.row + offset(g)], ['-', '-']])),
            itemStyle: { color },
            lineStyle: { color, width: 2, type: dash ?? 'solid', cap: 'round' },
            symbol: 'none',
            z: 2,
            ...NO_TIP,
          },
          {
            type: 'scatter',
            name: s.name,
            itemStyle: { color, borderColor: '#ffffff', borderWidth: 1.5 },
            symbol,
            symbolSize: symbol === 'rect' || symbol === 'roundRect' ? 9 : 10,
            emphasis: { focus: 'series', scale: 1.5 },
            z: 3,
            data: s.points.map((p) => ({ value: at(p), point: p, group: s.name, name: rowLabels[p.row] })),
          },
        ];
      }),
    },
  };
}
