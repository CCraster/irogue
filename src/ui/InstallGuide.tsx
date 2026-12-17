import { AddHomeIcon, CompassIcon, FullscreenEnterIcon, MoreDotsIcon, ShareIcon } from './Icons';
import { Modal } from './Modal';
import { useLayoutEffect } from 'react';
import { dismissInstallHint, recordInstallHintShown } from './mobileInstallHint';
import { detectMobileBrowserKind, type MobileBrowserKind } from './settingsStore';

interface GuideStep {
  icon: typeof ShareIcon;
  title: string;
  detail: string;
}

const GUIDE_CONFIG: Record<MobileBrowserKind, { badge: string; headline: string; steps: GuideStep[] }> = {
  safari: {
    badge: 'SAFARI',
    headline: '添加到主屏幕，隐藏地址栏',
    steps: [
      { icon: ShareIcon, title: '打开 Safari 分享菜单', detail: '点击「分享」，或从地址栏的页面菜单中选择「共享」' },
      { icon: AddHomeIcon, title: '选择「添加到主屏幕」', detail: '如有「作为网页 App 打开」选项，请开启后添加' },
      { icon: FullscreenEnterIcon, title: '从桌面图标启动', detail: '游戏会在独立窗口中打开，顶部保留系统状态栏' },
    ],
  },
  'ios-chrome': {
    badge: 'IOS CHROME',
    headline: '添加到主屏幕，隐藏地址栏',
    steps: [
      { icon: ShareIcon, title: '点击地址栏「分享」图标', detail: '位于页面顶部地址栏右侧' },
      { icon: AddHomeIcon, title: '选择「添加到主屏幕」', detail: '确认名称后完成桌面快捷入口添加' },
      { icon: FullscreenEnterIcon, title: '从桌面图标启动', detail: '游戏会在独立窗口中打开，顶部保留系统状态栏' },
    ],
  },
  'in-app': {
    badge: '内置浏览器',
    headline: '先在 Safari 中打开，再添加到主屏幕',
    steps: [
      { icon: MoreDotsIcon, title: '点击右上角「更多」按钮', detail: '打开当前应用内置浏览器的右上角菜单' },
      { icon: CompassIcon, title: '选择「在 Safari 中打开」', detail: '切换到系统浏览器后保留当前网址' },
      { icon: AddHomeIcon, title: '分享并「添加到主屏幕」', detail: '选择作为网页 App 打开，从桌面启动即可隐藏地址栏' },
    ],
  },
  android: {
    badge: 'ANDROID',
    headline: '从浏览器菜单添加到主屏幕',
    steps: [
      { icon: MoreDotsIcon, title: '打开浏览器菜单', detail: '在地址栏旁查找「更多」按钮' },
      { icon: AddHomeIcon, title: '优先选择「安装应用」', detail: '若只有「添加到主屏幕」，可用 Chrome 打开网址再安装' },
      { icon: FullscreenEnterIcon, title: '从桌面图标启动', detail: '普通快捷方式可能使用默认图标。若仍有系统栏，可尝试游戏内的全屏按钮' },
    ],
  },
  'android-in-app': {
    badge: '安卓内置浏览器',
    headline: '先在系统浏览器中打开',
    steps: [
      { icon: MoreDotsIcon, title: '打开当前应用的「更多」菜单', detail: '选择「在浏览器中打开」，或复制链接到浏览器' },
      { icon: AddHomeIcon, title: '打开浏览器菜单', detail: '选择「添加到主屏幕」或「安装应用」并确认' },
      { icon: FullscreenEnterIcon, title: '从桌面图标启动', detail: '下次可从主屏幕直接进入游戏' },
    ],
  },
  other: {
    badge: '浏览器全屏',
    headline: '当前浏览器未开放一键全屏接口',
    steps: [
      { icon: MoreDotsIcon, title: '打开浏览器菜单', detail: '查找浏览器自带的「全屏」或「添加到主屏幕」入口' },
      { icon: AddHomeIcon, title: '添加到主屏幕或桌面', detail: '以独立应用方式打开可自动隐藏地址栏' },
    ],
  },
};

/** 供全屏引导弹窗与系统设置共用的「添加到主屏幕」分步卡片，确保双入口文案与视觉统一。 */
export function InstallGuideSteps({ browserKind, compact = false }: { browserKind?: MobileBrowserKind; compact?: boolean }) {
  const kind = browserKind ?? detectMobileBrowserKind();
  const config = GUIDE_CONFIG[kind];
  return (
    <div className={`install-guide ${compact ? 'install-guide-inline' : ''}`}>
      <div className="install-guide-head">
        <span className="install-guide-badge">{config.badge}</span>
        <b>{config.headline}</b>
      </div>
      <div className="install-guide-save-callout" role="note">
        <b>保留游戏进度</b>
        <small>存档保存在本机。更换浏览器或重新安装前，请先在系统设置中导出存档。</small>
      </div>
      <ol className="install-guide-steps">
        {config.steps.map((step, index) => {
          const Icon = step.icon;
          return (
            <li key={step.title}>
              <span className="install-step-icon" aria-hidden="true"><Icon size={18}/></span>
              <span className="install-step-copy">
                <strong>{index + 1}. {step.title}</strong>
                <small>{step.detail}</small>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** 首次提醒与手动全屏帮助共用步骤，手动入口始终可用。 */
export function FullscreenGuideModal({ onClose, browserKind, mode = 'fullscreen' }: {
  onClose: () => void; browserKind?: MobileBrowserKind; mode?: 'fullscreen' | 'first-visit';
}) {
  const firstVisit = mode === 'first-visit';
  useLayoutEffect(() => { if (firstVisit) recordInstallHintShown(); }, [firstVisit]);
  return (
    <Modal compact className="install-guide-modal" title={firstVisit ? '推荐从桌面图标进入' : '开启沉浸全屏'} onClose={onClose}>
      <div className="inspect-body install-guide-modal-body">
        <div className="install-guide-scroll">
          {firstVisit && <p className="install-guide-intro">安装后从主屏幕启动，给游戏画面留出更多空间。</p>}
          <InstallGuideSteps browserKind={browserKind}/>
        </div>
        <footer className="install-guide-actions">
          {firstVisit && <button onClick={() => { dismissInstallHint(); onClose(); }}>不再提醒</button>}
          <button className="primary" onClick={onClose}>{firstVisit ? '我知道了，先体验' : '我知道了'}</button>
        </footer>
      </div>
    </Modal>
  );
}
