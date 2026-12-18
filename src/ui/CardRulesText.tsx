import type { ReactNode } from 'react';
import type { Keyword } from '../engine';
import { parseCardRules } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';

const KEYWORD_SHORT_LABEL: Record<Keyword, string> = {
  taunt: '嘲讽',
  shield: '护盾',
  rush: '突袭',
  onPlay: '入场',
  onDeath: '宕机',
  freeze: '冻结',
  overload: '过载',
};

type HighlightKind = 'dmg' | 'stat' | 'def' | 'res' | 'trig';

// 按核心收益语义分层着色，让伤害、属性成长、护甲冻结与抽牌回费在 0.3 秒内跳出。
const BODY_TOKEN_RE = new RegExp(
  [
    // 1. 伤害 / 破坏
    '(?<dmg>敌方全场(?:节点)?打\\s*\\d+|敌全体打\\s*\\d+|(?:额外)?(?:造成|受到)\\s*\\d+\\s*点伤害|造成(?:等同|当前护甲)[^，。；]+伤害|等量伤害|群伤\\s*\\d+|伤害\\s*\\d+|打\\s*\\d+|消灭(?:一个)?(?:敌方节点|目标节点)?|摧毁)',
    // 2. 属性成长 / 双倍 / 减费
    '(?<stat>[+-]\\d+\\/[+-]\\d+|[+-]\\d+\\s*(?:攻击|生命|攻|费)|双倍伤害|伤害翻倍|双倍|费用(?:减少|减|\\s*-)\\s*\\d+|减\\s*\\d+\\s*费)',
    // 3. 护甲 / 护盾 / 回复 / 冻结 / 嘲讽
    '(?<def>\\d+\\s*点(?:可用性)?护甲|护甲\\s*\\+?\\d+|恢复\\s*\\d+\\s*点(?:可用性)?|回\\s*\\d+\\s*血|回\\s*\\d+(?!\\s*算力)|冻结|护盾|嘲讽)',
    // 4. 抽牌 / 算力 / 召唤 / 突袭 / 过载 / 负载
    '(?<res>抽\\s*\\d+\\s*张牌|抽\\s*\\d+|(?:获得|回复)\\s*\\d+\\s*点?(?:可用)?算力|回\\s*\\d+\\s*算力|算力\\s*\\+\\d+|\\+\\d+\\s*算力|锁定\\s*\\d+\\s*算力|召唤\\s*[一二两三四五\\d]+\\s*个\\s*\\d+\\/\\d+(?:\\s*(?:突袭|嘲讽))?|招(?:两个|三个|\\s*\\d+\\s*个)?\\s*\\d+\\/\\d+(?:\\s*(?:突袭|嘲讽))?|突袭|过载\\s*\\d+|(?:降低|降载)\\s*\\d+\\s*点?负载|降载\\s*\\d+|负载\\s*-\\d+|同名免(?:基础)?负?载|负载\\s*(?:6～9|低于\\s*10)|高载|满载)',
    // 5. 卡面短句里的触发词
    '(?<trig>入场(?:时)?|宕机|连击|光环|待机|就绪|完成状态|事务确认\\+?)',
  ].join('|'),
  'g',
);

function renderHighlighted(text: string, includeTriggers = false): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let index = 0;
  BODY_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BODY_TOKEN_RE.exec(text)) !== null) {
    const groups = match.groups as Record<HighlightKind, string | undefined>;
    const kind = (['dmg', 'stat', 'def', 'res', ...(includeTriggers ? ['trig'] : [])] as HighlightKind[])
      .find(k => groups[k] !== undefined);
    if (!kind) continue;
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    nodes.push(<span className={`card-hl hl-${kind}`} key={index++}>{match[0]}</span>);
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

/** 实体卡面短句高亮：按「 · 」拆分要点并对关键词、触发词、核心数值上色分层。 */
export function CardShortEffect({ text }: { text: string }) {
  const parts = text.split(/\s*·\s*/).filter(Boolean);
  return <span className="card-short-rich">{parts.map((part, i) => (
    <span className="card-short-seg" key={i}>
      {i > 0 && <i className="card-short-dot" aria-hidden="true">·</i>}
      {renderHighlighted(part, true)}
    </span>
  ))}</span>;
}

/** 炉石式卡牌特效排版：关键词彩色置顶、触发时机独立徽标、核心数值高亮、边界补充弱化。 */
export function CardRulesText({
  theme,
  rulesText,
  keywords = [],
  compact = false,
  showKeywordSummary = false,
}: {
  theme: ThemePack;
  rulesText: string;
  keywords?: readonly Keyword[];
  /** 悬停预览等紧凑容器使用更紧凑的行距与字号。 */
  compact?: boolean;
  /** 无独立关键词说明栏时（如悬停卡与图鉴详情），纯关键词卡补充简短词条含义。 */
  showKeywordSummary?: boolean;
}) {
  const parsed = parseCardRules(rulesText, keywords);
  return <div className={`card-rules-rich${compact ? ' compact' : ''}`}>
    {parsed.keywords.length > 0 && <div className="card-rules-keywords">
      {parsed.keywords.map(k => (
        <span className="card-keyword-chip" data-kw={k} key={k} title={theme.terminology.keywords[k].shortDesc}>
          {KEYWORD_SHORT_LABEL[k]}
        </span>
      ))}
    </div>}
    {parsed.clauses.length > 0 ? <div className="card-rules-clauses">
      {parsed.clauses.map((clause, i) => (
        <div className="card-rules-row" key={i}>
          <p className="card-rules-clause">
            {clause.trigger && (
              <span className="card-trigger-badge" data-kind={clause.triggerKind}>{clause.trigger}</span>
            )}
            <span className="card-rules-body">{renderHighlighted(clause.body)}</span>
          </p>
          {clause.note && <p className="card-rules-note">{clause.note}</p>}
        </div>
      ))}
    </div> : showKeywordSummary && parsed.keywords.length > 0 ? <div className="card-rules-clauses keyword-summary">
      {parsed.keywords.map(k => {
        const desc = theme.terminology.keywords[k].shortDesc;
        const m = desc.match(/^([^：:]+)[：:]\s*(.+)$/);
        return <p className="card-rules-clause" key={k}>
          {m ? <><span className="card-trigger-badge" data-kind="passive">{m[1]}</span><span className="card-rules-body">{renderHighlighted(m[2])}</span></> : <span className="card-rules-body">{desc}</span>}
        </p>;
      })}
    </div> : null}
  </div>;
}
