import { useEffect, useState } from 'react';
import { FullscreenEnterIcon, FullscreenExitIcon } from './Icons';
import { getFullscreenControl } from './settingsStore';

/** 首页、战斗与设置共用同一状态，系统手势退出全屏后及时恢复入口。 */
export function useFullscreenControl() {
  const [control, setControl] = useState(getFullscreenControl);
  useEffect(() => {
    const update = () => setControl(getFullscreenControl());
    const media = window.matchMedia?.('(display-mode: fullscreen)');
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    media?.addEventListener?.('change', update);
    update();
    return () => {
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
      media?.removeEventListener?.('change', update);
    };
  }, []);
  return control;
}

export function FullscreenButton({ onClick, size = 22, label }: { onClick: () => void; size?: number; label?: string }) {
  const control = useFullscreenControl();
  if (control === 'standalone' || control === 'fullscreen') return null;
  const active = control === 'exit';
  const Icon = active ? FullscreenExitIcon : FullscreenEnterIcon;
  return <button onClick={event => { event?.currentTarget?.blur?.(); onClick(); }} aria-label={active ? '退出全屏' : label ?? '进入全屏'}><Icon size={size}/>{label && <span>{active ? '退出全屏' : label}</span>}</button>;
}
