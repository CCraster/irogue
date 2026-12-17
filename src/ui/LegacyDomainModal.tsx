import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import {
  dismissLegacyNotice,
  LEGACY_REDIRECT_SECONDS,
  LEGACY_REDIRECT_TARGET,
} from './legacyDomain';

export interface LegacyDomainModalProps {
  /** 跳转目标完整 URL，默认指向新主域名根路径。 */
  targetUrl?: string;
  /** 倒计时总秒数，默认 8 秒。 */
  seconds?: number;
  /** 预览模式（?preview-migrate=1）下点击取消不写入 sessionStorage 抑制标记。 */
  preview?: boolean;
  /** 关闭弹窗回调。 */
  onClose: () => void;
  /** 覆盖跳转动作，便于测试拦截验证。 */
  onRedirect?: (url: string) => void;
}

/** 旧版 pages.dev 域名入口迁移提示弹窗，兼容钛金青铜与赛博青蓝两套视觉主题。 */
export function LegacyDomainModal({
  targetUrl = `${LEGACY_REDIRECT_TARGET}/`,
  seconds = LEGACY_REDIRECT_SECONDS,
  preview = false,
  onClose,
  onRedirect,
}: LegacyDomainModalProps) {
  const totalSeconds = Math.max(1, Math.floor(seconds));
  const [remaining, setRemaining] = useState(totalSeconds);
  const doneRef = useRef(false);

  const performRedirect = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (onRedirect) {
      onRedirect(targetUrl);
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.replace(targetUrl);
    }
  }, [onRedirect, targetUrl]);

  const handleCancel = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    if (!preview) dismissLegacyNotice();
    onClose();
  }, [onClose, preview]);

  useEffect(() => {
    doneRef.current = false;
    setRemaining(totalSeconds);
    const timer = window.setInterval(() => {
      setRemaining(prev => {
        if (prev <= 1) {
          window.clearInterval(timer);
          performRedirect();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [performRedirect, totalSeconds]);

  const progressRatio = Math.max(0, Math.min(1, remaining / totalSeconds));

  return (
    <Modal
      compact
      className="legacy-domain-modal"
      title="站点已迁移至新地址"
      closeOnBackdrop={false}
      onClose={handleCancel}
    >
      <div className="inspect-body legacy-domain-body">
        <div className="legacy-domain-scroll">
          <div className="legacy-domain-badge">
            <i className="legacy-domain-dot" aria-hidden="true" />
            <span>新地址已上线</span>
          </div>
          <p className="legacy-domain-copy">
            当前访问的是旧版入口，加载可能较慢。建议前往新地址 <strong>irogue.craster.top</strong>，访问更流畅稳定。
          </p>
          <div className="legacy-domain-target" aria-label="新访问地址">
            <span>https://irogue.craster.top</span>
          </div>
          <div className="legacy-domain-save-note" role="note">
            <strong>旧地址进度提醒</strong>
            <small>如需迁移旧地址进度，可点「取消」后在设置中导出存档码。</small>
          </div>
          <div className="legacy-domain-countdown">
            <div className="legacy-domain-progress-track" aria-hidden="true">
              <span
                className="legacy-domain-progress-fill"
                style={{ transform: `scaleX(${progressRatio})` }}
              />
            </div>
            <span className="legacy-domain-countdown-text">{remaining} 秒后自动前往新地址</span>
          </div>
        </div>
        <footer className="legacy-domain-actions">
          <button type="button" onClick={handleCancel}>取消</button>
          <button type="button" className="primary" onClick={performRedirect}>
            立即跳转 ({remaining}s)
          </button>
        </footer>
      </div>
    </Modal>
  );
}
