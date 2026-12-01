import { useState } from 'react';
import { ParseError, SUPPORTED_EXTENSIONS } from '../lib/parse.ts';
import { ProjectLinks } from './ProjectLinks.tsx';

interface HomeProps {
  onLoad: (file: File) => Promise<void>;
  onLoadMany?: (files: File[]) => Promise<void>;
  onDemo: () => Promise<void>;
  resumeTitle?: string;
  onResume?: () => void;
  snapshot?: { title: string; fileName: string; savedAt: string } | null;
  onRestoreSnapshot?: () => void;
  onDiscardSnapshot?: () => void;
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="4" fill="#1f2933" />
      <rect x="7" y="16" width="4" height="9" rx="0" fill="#ffffff" />
      <rect x="14" y="11" width="4" height="14" rx="0" fill="#ffffff" />
      <rect x="21" y="7" width="4" height="18" rx="0" fill="#ffffff" />
    </svg>
  );
}

export function Brand({ onClick }: { onClick: () => void }) {
  return (
    <button className="brand" onClick={onClick} aria-label="回到首页">
      <Logo />
      <b>Readout</b>
      <span className="brand-sub">问卷读数</span>
    </button>
  );
}

interface FileDropProps {
  onLoad: (file: File) => Promise<void>;
  onLoadMany?: (files: File[]) => Promise<void>;
  onError: (msg: string) => void;
  compact?: boolean;
}

export function FileDrop({ onLoad, onLoadMany, onError, compact }: FileDropProps) {
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  const handle = async (files: File[]) => {
    if (files.length === 0) return;
    setBusy(true);
    try {
      if (files.length > 1 && onLoadMany) await onLoadMany(files);
      else await onLoad(files[0]);
    } catch (e) {
      onError(e instanceof ParseError ? e.message : `读取失败：${e instanceof Error ? e.message : '未知错误'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <label
      className={`dropzone${dragging ? ' dragging' : ''}${compact ? ' compact' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void handle(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        type="file"
        accept={SUPPORTED_EXTENSIONS.map((x) => `.${x}`).join(',')}
        multiple
        onChange={(e) => {
          void handle(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
        disabled={busy}
      />
      <span className={compact ? 'btn' : 'btn primary'}>{busy ? '正在读取…' : compact ? '换一份文件' : '选择问卷文件'}</span>
      {!compact && <span className="drop-hint">支持 .xlsx / .xls / .csv，最多 10 万行且不超过 300 万个数据单元格 · 可拖入或一次选择多个文件（Qualtrics 数据 + *_questions.csv）</span>}
    </label>
  );
}

export function Home({ onLoad, onLoadMany, onDemo, resumeTitle, onResume, snapshot, onRestoreSnapshot, onDiscardSnapshot }: HomeProps) {
  const [error, setError] = useState('');
  const [demoBusy, setDemoBusy] = useState(false);

  const loadDemo = async () => {
    setError('');
    setDemoBusy(true);
    try {
      await onDemo();
    } catch (e) {
      setError(e instanceof Error ? e.message : '示例数据加载失败。');
    } finally {
      setDemoBusy(false);
    }
  };

  return (
    <main className="home">
      <div className="home-brand">
        <Logo size={34} />
        <b>Readout</b>
        <span>问卷读数</span>
      </div>

      <section className="hero">
        <h1>
          把问卷导出的 Excel，
          <br />
          变成一份能直接分享的分析报告。
        </h1>
        <p className="lede">
          上传问卷星、腾讯问卷导出的文件，自动识别题型、生成图表，用你自己的模型归纳开放题。
          <br />
          文件与常规分析在浏览器里完成，不上传；只有你主动点击开放题「归纳主题」时，该题回答才会发送给你配置的模型服务商。
        </p>

        <FileDrop onLoad={onLoad} onLoadMany={onLoadMany} onError={setError} />
        <button className="link demo-link" onClick={() => void loadDemo()} disabled={demoBusy}>
          {demoBusy ? '正在加载…' : '先看看示例数据：128 份「大学生 AI 工具使用调查」→'}
        </button>
        {error && <p className="alert home-alert">{error}</p>}
        {resumeTitle && onResume && (
          <p className="resume">
            上一份文件还在内存里：
            <button className="link" onClick={onResume}>
              返回「{resumeTitle}」→
            </button>
          </p>
        )}
        {!resumeTitle && snapshot && onRestoreSnapshot && onDiscardSnapshot && (
          <div className="resume resume-card">
            <p>
              本机保留了一份分析：<b>{snapshot.title}</b>
            </p>
            <p className="resume-meta">
              {snapshot.fileName} · 保存于 {snapshot.savedAt}
            </p>
            <div className="resume-actions">
              <button type="button" className="btn ghost" onClick={onRestoreSnapshot}>
                继续上次分析
              </button>
              <button type="button" className="link" onClick={onDiscardSnapshot}>
                清除本机副本
              </button>
            </div>
          </div>
        )}
      </section>

      <ul className="points">
        <li><b>自动识题型</b></li>
        <li><b>图表与关键发现</b></li>
        <li><b>AI 读开放题</b></li>
        <li><b>一键成报告</b></li>
      </ul>

      <footer className="home-foot">
        <span>本地优先 · 开源 MIT · 默认不在浏览器中保留问卷数据</span>
        <ProjectLinks />
      </footer>
    </main>
  );
}
