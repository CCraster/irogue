import { Component, type ReactNode, type ErrorInfo } from 'react';
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('[iRogue render]', error, info.componentStack); }
  render() { return this.state.failed ? <main className="fatal-screen"><h1>连接暂时中断</h1><p>可尝试重新加载，从本机已保存的节点继续。</p><button onClick={() => location.reload()}>重新连接</button></main> : this.props.children; }
}
