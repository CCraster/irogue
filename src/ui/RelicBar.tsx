import { useState } from 'react';
import { CURRENT_RULES_VERSION, type RulesVersion } from '../engine';
import { getRelicPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import type { Inspection } from './state';
import { MicroButton } from './MicroButton';
import { anchoredHint } from './anchoredHint';
import { Modal } from './Modal';
import { RelicIcon, ChevronRightIcon } from './Icons';

/**
 * 顶栏已装配插件条（战斗 `.hud-bar` / 星图 `.run-bar` 共用）：
 * - 桌面端最多并排展示 4 枚插件，超出折叠为 `+N` 按钮打开总览弹层；
 * - 移动端（竖屏与矮横屏）自动收口为单枚紧凑聚合按钮（显示插件数量并在触发时脉冲高亮），
 *   彻底根除旧版 55px 窄洞四向乱滚与挤压顶栏图标的问题。
 */
export function RelicBar({
  relicIds,
  theme,
  triggeredRelicId,
  onInspect,
  maxInline = 4,
  compactOnly = false,
  rulesVersion = CURRENT_RULES_VERSION,
}: {
  relicIds: readonly string[];
  theme: ThemePack;
  triggeredRelicId?: string;
  onInspect: (target: Inspection) => void;
  maxInline?: number;
  compactOnly?: boolean;
  rulesVersion?: RulesVersion;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [preview, setPreview] = useState<{ anchor: HTMLButtonElement; id: string }>();
  if (!relicIds.length) return null;

  const visibleInline = relicIds.slice(0, maxInline);
  const overflowCount = Math.max(0, relicIds.length - maxInline);
  const anyTriggered = !!triggeredRelicId && relicIds.includes(triggeredRelicId);

  return (
    <>
      <div className={`relics ${compactOnly ? 'relics-compact-only' : ''}`}>
        {!compactOnly && (
          <div className="relics-inline">
            {visibleInline.map(id => {
              const relic = getRelicPresentation(theme, id, rulesVersion);
              if (!relic) return null;
              const isTriggered = triggeredRelicId === id;
              return (
                <MicroButton
                  key={id}
                  feedback=""
                  onPointerEnter={event => { if (event.pointerType === 'mouse') setPreview({ anchor: event.currentTarget, id }); }}
                  onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setPreview({ anchor: event.currentTarget, id }); }}
                  onPointerLeave={() => setPreview(undefined)}
                  onBlur={() => setPreview(undefined)}
                  onKeyDown={event => { if (preview && event.key === 'Escape') { event.stopPropagation(); setPreview(undefined); } }}
                  className={isTriggered ? 'relic-triggered' : ''}
                  aria-label={relic.name}
                  onClick={() => { setPreview(undefined); onInspect({ kind: 'relic', relicId: id }); }}
                >
                  <RelicIcon size={16} />
                  {isTriggered && <small className="relic-float">插件触发</small>}
                </MicroButton>
              );
            })}
            {preview && visibleInline.includes(preview.id) && anchoredHint(preview.anchor,
              <span className="micro-hint" role="status">{getRelicPresentation(theme, preview.id, rulesVersion).rulesText}</span>)}
            {overflowCount > 0 && (
              <button
                type="button"
                className={`relics-overflow-btn ${anyTriggered && !visibleInline.includes(triggeredRelicId!) ? 'relic-triggered' : ''}`}
                aria-label={`查看全部 ${relicIds.length} 个已装配${theme.terminology.relicName}`}
                onClick={() => setDrawerOpen(true)}
              >
                {`+${overflowCount}`}
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className={`relics-summary-btn ${anyTriggered ? 'relic-triggered' : ''}`}
          aria-label={`已装配 ${relicIds.length} 个${theme.terminology.relicName}，点击查看详情`}
          onClick={() => setDrawerOpen(true)}
        >
          <RelicIcon size={15} />
          <span>×{relicIds.length}</span>
          {anyTriggered && <small className="relic-float">触发</small>}
        </button>
      </div>

      {drawerOpen && (
        <Modal
          compact
          title={`已装配${theme.terminology.relicName}（${relicIds.length}）`}
          onClose={() => setDrawerOpen(false)}
        >
          <div className="relic-overview-list">
            {relicIds.map(id => {
              const relic = getRelicPresentation(theme, id, rulesVersion);
              if (!relic) return null;
              return (
                <button
                  type="button"
                  key={id}
                  className={`relic-overview-item ${triggeredRelicId === id ? 'is-triggered' : ''}`}
                  onClick={() => {
                    setDrawerOpen(false);
                    onInspect({ kind: 'relic', relicId: id });
                  }}
                >
                  <span className="relic-overview-icon"><RelicIcon size={18} /></span>
                  <div className="relic-overview-copy">
                    <b>{relic.name}</b>
                    <p>{relic.rulesText}</p>
                  </div>
                  <ChevronRightIcon size={15} />
                </button>
              );
            })}
          </div>
        </Modal>
      )}
    </>
  );
}
