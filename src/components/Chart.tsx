import * as echarts from 'echarts/core';
import { useEffect, useRef, useState } from 'react';
import type { ChartOption } from '../lib/charts.ts';

interface ChartProps {
  option: ChartOption;
  height: number;
  width?: number;
  /**
   * Report/print charts must exist even when they are outside the viewport.
   * Interactive pages lazy-mount them when they approach the viewport.
   */
  eager?: boolean;
}

export function Chart({ option, height, width, eager = false }: ChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.ECharts | null>(null);
  const [visible, setVisible] = useState(eager);

  useEffect(() => {
    if (eager) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setVisible(true);
        observer.disconnect();
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [eager]);

  useEffect(() => {
    if (!visible) return;
    const el = ref.current;
    if (!el) return;
    const instance = echarts.init(el, undefined, { renderer: 'svg' });
    chart.current = instance;
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(el);
    // 打印前浏览器会切换版式，图表需要按打印宽度重排一次。
    const media = window.matchMedia('print');
    const resize = () => instance.resize();
    media.addEventListener('change', resize);
    window.addEventListener('beforeprint', resize);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', resize);
      window.removeEventListener('beforeprint', resize);
      instance.dispose();
      chart.current = null;
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const inReport = !!ref.current?.closest('.page');
    const themed = {
      ...option,
      textStyle: {
        fontFamily: inReport
          ? '"Noto Serif CJK SC", "Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, serif'
          : 'Inter, "Noto Sans CJK SC", "PingFang SC", system-ui, sans-serif',
        color: inReport ? '#111111' : '#1f2933',
        ...(option as { textStyle?: Record<string, unknown> }).textStyle,
      },
    } as ChartOption;
    chart.current?.setOption(themed, true);
  }, [option, visible]);

  return (
    <div ref={ref} className={`chart${visible ? '' : ' chart-pending'}`} style={{ height, ...(width ? { width } : {}) }} aria-busy={!visible}>
      {!visible && <span className="chart-wait" aria-hidden="true" />}
    </div>
  );
}
