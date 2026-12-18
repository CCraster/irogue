import { computeManaCurve6, type DeckCardEntry, type RulesVersion } from '../engine';
import { ChartIcon, ChevronRightIcon } from './Icons';

export const MANA_BIN_LABELS = ['0', '1', '2', '3', '4', '5+'] as const;

export function manaDistribution(cards: readonly DeckCardEntry[], rulesVersion: RulesVersion = 0) {
  const curve = computeManaCurve6(cards, rulesVersion);
  return {
    bins: curve.bins.map(b => b.count),
    labels: curve.bins.map(b => b.label),
    units: curve.unitCount,
    spells: curve.spellCount,
    avgCost: +curve.avgCost.toFixed(1),
  };
}

/** 六档（0 / 1 / 2 / 3 / 4 / 5+）算力曲线；支持选牌悬停/点选时的虚线预览增量与均费变化。 */
export function ManaCurveBar({
  cards,
  previewCardIds,
  compact = false,
  rulesVersion = 0,
}: {
  cards: readonly DeckCardEntry[];
  previewCardIds?: readonly string[];
  compact?: boolean;
  rulesVersion?: RulesVersion;
}) {
  const base = manaDistribution(cards, rulesVersion);
  const hasPreview = !!previewCardIds?.length;
  const after = hasPreview
    ? manaDistribution([...cards, ...previewCardIds.map((defId, i) => ({ uid: `preview_${i}`, defId }))], rulesVersion)
    : null;
  const max = Math.max(1, ...base.bins, ...(after?.bins ?? []));
  const avgDiff = after ? +(after.avgCost - base.avgCost).toFixed(1) : 0;

  return (
    <section
      className={`mana-curve ${compact ? 'mana-curve-compact' : ''} ${hasPreview ? 'has-preview' : ''}`}
      aria-label="卡组费用曲线"
    >
      <div className="mana-curve-head">
        <ChartIcon size={18} />
        <b>
          {compact ? '卡组费用分布' : '算力曲线'} · 均费 {base.avgCost.toFixed(1)}
        </b>
        {/* 宽度和行高保持不变，避免按下预览时把下方的领取按钮挤出触点。 */}
        <span className="mana-preview-slot" aria-live="polite">
          {after && <span
            className={`mana-avg-preview ${avgDiff > 0 ? 'up' : avgDiff < 0 ? 'down' : 'flat'}`}
          >
            <ChevronRightIcon size={11} />
            {after.avgCost.toFixed(1)}
          </span>}
        </span>
        <small>节点 {base.units} / 指令 {base.spells}</small>
      </div>
      <div className="mana-columns mana-columns-6">
        {base.bins.map((n, i) => {
          const afterN = after ? after.bins[i] : n;
          const delta = Math.max(0, afterN - n);
          const label = MANA_BIN_LABELS[i];
          const aria = `${label === '5+' ? '5 费及以上' : `${label} 费`} ${n} 张${delta > 0 ? `，选中后增加 ${delta} 张` : ''}`;
          return (
            <div key={label} className={delta > 0 ? 'has-delta' : undefined} aria-label={aria}>
              <b>
                {n}
                {delta > 0 && <em className="mana-count-delta">+{delta}</em>}
              </b>
              <span className="mana-track">
                {delta > 0 && (
                  <i
                    className="mana-bar-ghost"
                    style={{ transform: `scaleY(${afterN / max})` }}
                    aria-hidden="true"
                  />
                )}
                <i
                  className="mana-bar-solid"
                  style={{ transform: `scaleY(${n / max})` }}
                  aria-hidden="true"
                />
              </span>
              <small>{label}</small>
            </div>
          );
        })}
      </div>
    </section>
  );
}
