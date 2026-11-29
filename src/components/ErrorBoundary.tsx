import { Component } from 'react';
import type { ReactNode } from 'react';
import { isChunkLoadError } from '../lib/chunkError.ts';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const staleChunk = isChunkLoadError(error);
    return (
      <section className="crash">
        <h1>这个视图出错了</h1>
        <p>
          {staleChunk
            ? '页面引用的旧资源已被新版本替换，重新加载后会使用最新版本。'
            : '数据还在浏览器内存里，可以重试，或从顶部返回其他页面。'}
        </p>
        <pre>{error.message}</pre>
        <button
          className="btn"
          onClick={() => {
            if (staleChunk) {
              (window as Window & { __readoutReloading?: boolean }).__readoutReloading = true;
              window.location.reload();
            } else this.setState({ error: null });
          }}
        >
          {staleChunk ? '重新加载' : '重试'}
        </button>
      </section>
    );
  }
}