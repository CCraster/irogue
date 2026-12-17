import { useMemo } from 'react';
import { BattleSwordsIcon, SparkleIcon } from './Icons';

const LOADING_TIPS = [
  '直接从英雄技能图标向上拖动即可快速施放，无需长按等待',
  '外圈翡翠绿光表示可操作，炽琥珀金表示连击或协同条件已激活',
  '长按场上任意随从可原地查看词条与后端原理，不误触攻击',
  '敌方存在嘲讽盾框节点时，随从攻击必须优先击破嘲讽目标',
  '短点英雄或 Boss 头像可触发随战局变化的情绪彩蛋',
] as const;

export function LoadingCurtain({ stageLabel, encounterName }: { stageLabel?: string; encounterName?: string } = {}) {
  const tip = useMemo(
    () => LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)],
    [],
  );
  return (
    <div className="loading-curtain" role="status" aria-live="polite">
      <div className="loading-grid-bg" aria-hidden="true" />
      <div className="loading-rift-line" aria-hidden="true" />
      <section className="loading-console">
        <i className="loading-corner tl" aria-hidden="true" />
        <i className="loading-corner tr" aria-hidden="true" />
        <i className="loading-corner bl" aria-hidden="true" />
        <i className="loading-corner br" aria-hidden="true" />

        <div className="loading-reactor" aria-hidden="true">
          <span className="reactor-glow" />
          <span className="reactor-ring outer" />
          <span className="reactor-ring inner" />
          <span className="reactor-core">
            <BattleSwordsIcon size={24} />
          </span>
        </div>

        <span className="loading-eyebrow">
          {stageLabel ? `${stageLabel} · 战场链路同步` : 'BATTLEFIELD LINK / SYNC'}
        </span>

        <div className="loading-title-row">
          <p>正在连接战场</p>
          <span className="loading-signal-bars" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </div>

        {encounterName && (
          <div className="loading-target">
            <span>当前遭遇</span>
            <b>{encounterName}</b>
          </div>
        )}

        <div className="loading-bar-track" aria-hidden="true">
          <i className="loading-bar-sweep" />
        </div>

        <small className="loading-tip">
          <SparkleIcon size={12} />
          <span>{tip}</span>
        </small>
      </section>
    </div>
  );
}
