import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import { Modal } from './Modal';

interface Closable { onClose: () => void }

function DelayedLoadingModal({ onClose }: Closable) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return visible ? <Modal compact title="正在加载" onClose={onClose}>
    <div className="inspect-body modal-pending" role="status"><i aria-hidden="true"/>正在加载内容…</div>
  </Modal> : null;
}

function LoadFailure({ onClose }: Closable) {
  return <Modal compact title="暂时无法打开" onClose={onClose}>
    <div className="inspect-body">
      <p>内容加载受阻，当前进度已保存在本机。请检查网络后重新加载。</p>
      <div className="confirm-actions">
        <button onClick={onClose}>返回</button>
        <button className="primary" onClick={() => window.location.reload()}>重新加载</button>
      </div>
    </div>
  </Modal>;
}

/** 每个弹窗独立暂停。预热前检查在线状态防污染模块缓存；失败后释放实例并提供恢复入口。 */
export function lazyModal<P extends Closable>(load: () => Promise<{ default: ComponentType<P> }>) {
  let ready: ComponentType<P> | undefined;
  let deferred: ComponentType<P> | undefined;
  const createDeferred = () => lazy(() => load().then(mod => {
    ready = mod.default;
    return mod;
  }).catch(error => {
    console.error('[iRogue] 弹窗加载失败', error);
    deferred = undefined;
    return { default: LoadFailure as ComponentType<P> };
  }));
  function Dialog(props: P) {
    const Content = ready ?? (deferred ??= createDeferred());
    return <Suspense fallback={<DelayedLoadingModal onClose={props.onClose}/>}>
      <Content {...props}/>
    </Suspense>;
  }
  Dialog.preload = async () => {
    if (ready || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    try { ready = (await load()).default; }
    catch (error) { console.warn('[iRogue] 弹窗预加载失败', error); }
  };
  return Dialog;
}
