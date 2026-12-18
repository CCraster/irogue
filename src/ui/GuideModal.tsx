import { useState } from 'react';
import {
  CURRENT_RULES_VERSION,
  getAscensionRules,
  getBattleBudgetReward,
  getInitialLoadValue,
  getMeltdownDamage,
  hasSystemLoad,
  hasWave1Rules,
  PAID_REROLL_COST,
  QUIZ_CORRECT_BUDGET,
  type ChallengeModeId,
  type RulesVersion,
} from '../engine';
import type { ThemePack } from '../themes/types';
import { Modal } from './Modal';
import {
  BattleSwordsIcon,
  BoltIcon,
  BossCrownIcon,
  CampFireIcon,
  CompassIcon,
  EliteSkullIcon,
  EventOrbIcon,
  HeartIcon,
  DeckIcon,
  SparkleIcon,
  SwordIcon,
} from './Icons';

export type GuideTab = 'basics' | 'hand' | 'board' | 'campaign';

const GUIDE_TABS: readonly { id: GuideTab; label: string }[] = [
  { id: 'basics', label: '快速上手与手势' },
  { id: 'hand', label: '手牌与牌面标识' },
  { id: 'board', label: '场上状态与机制' },
  { id: 'campaign', label: '征程地图与进阶' },
];

function pickCardArt(theme: ThemePack, preferredIds: string[], fallbackRarity?: 'common' | 'rare' | 'epic' | 'legendary'): { name: string; artPath: string; cost: number } {
  for (const id of preferredIds) {
    const card = theme.cards[id];
    if (card) return { name: card.name, artPath: card.artPath, cost: id.includes('_1_') ? 1 : id.includes('_2_') ? 2 : 3 };
  }
  if (fallbackRarity) {
    const found = Object.values(theme.cards).find(c => c.rarity === fallbackRarity);
    if (found) return { name: found.name, artPath: found.artPath, cost: 3 };
  }
  const first = Object.values(theme.cards)[0];
  return { name: first?.name ?? '示例卡牌', artPath: first?.artPath ?? '', cost: 2 };
}

/** 亡语与光环矢量徽标，与战场 CardSprite 几何绘制保持 1:1 对应。 */
function EmblemGlyph({ kind }: { kind: 'deathrattle' | 'aura' }) {
  if (kind === 'deathrattle') {
    return (
      <svg className="guide-emblem-svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="10.5" fill="#050a14" />
        <polygon points="12,3 21,12 12,21 3,12" fill="#26123b" stroke="#dcaeff" strokeWidth="1.7" />
        <polygon points="12,7.5 16.5,12 12,16.5 7.5,12" fill="#ffcf78" />
      </svg>
    );
  }
  return (
    <svg className="guide-emblem-svg" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#050a14" />
      <circle cx="12" cy="12" r="7.5" fill="#092434" stroke="#38f2e6" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="3.2" fill="#ffe08a" />
      <path d="M12 2.5v3.5M12 18v3.5M2.5 12h3.5M18 12h3.5" stroke="#8efaff" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** 实时可复用的玩法与状态图解内容，供独立弹窗与架构图鉴标签页共用。 */
export function GuideContent({ theme, initialTab = 'basics', rulesVersion = CURRENT_RULES_VERSION, ascensionLevel = 0, challengeMode, onResetOnboarding }: { theme: ThemePack; initialTab?: GuideTab; rulesVersion?: RulesVersion; ascensionLevel?: number; challengeMode?: ChallengeModeId; onResetOnboarding?: () => void }) {
  const [tab, setTab] = useState<GuideTab>(initialTab);
  const [replayed, setReplayed] = useState(false);
  const playableSample = pickCardArt(theme, ['unit_rush_1_1'], 'common');
  const comboSample = pickCardArt(theme, ['spell_dmg_1_2', 'unit_van_2_3'], 'common');
  const overloadSample = pickCardArt(theme, ['spell_spawn_two_3', 'spell_spawn_three_4'], 'rare');
  const shieldSample = pickCardArt(theme, ['unit_shield_2_2', 'unit_shield_taunt_3_2_3'], 'common');
  const tauntSample = pickCardArt(theme, ['unit_taunt_1_3', 'unit_taunt_3_2_5'], 'common');
  const deathSample = pickCardArt(theme, ['unit_death_summon_4_3_3', 'unit_death_aoe_4_3_2'], 'rare');
  const auraSample = pickCardArt(theme, ['unit_aura_atk_3_2_3', 'unit_aura_rush_5_3_5'], 'rare');
  const raritySamples = (['common', 'rare', 'epic', 'legendary'] as const).map(rarity => ({
    rarity,
    label: { common: '普通 · 精钢', rare: '稀有 · 晶蓝', epic: '史诗 · 紫晶', legendary: '传说 · 鎏金' }[rarity],
    desc: {
      common: '标准战术金属框，稳定构成卡组骨架',
      rare: '蓝晶倒角框配双侧翼饰与蓝宝石',
      epic: '紫晶棱框配尖翼饰，自带高阶爆发联动',
      legendary: '鎏金星冠顶饰与动态金属扫光，核心王牌',
    }[rarity],
    card: pickCardArt(theme, [], rarity),
  }));

  const isV2 = hasWave1Rules({ rulesVersion });
  const ascRules = getAscensionRules(ascensionLevel, rulesVersion);
  const normalBudget = getBattleBudgetReward('battle', challengeMode);
  const eliteBudget = getBattleBudgetReward('elite', challengeMode);
  const battleNodeDesc = ascRules.battleHeal > 0
    ? ascensionLevel >= 2
      ? `标准遭遇战，当前压测 L${ascensionLevel} 下胜利恢复 ${ascRules.battleHeal} 点可用性并三选一流派卡包，稳步补强费用曲线。`
      : `标准遭遇战，胜利恢复 ${ascRules.battleHeal} 点可用性（压测 L2 起降至 4 点）并三选一流派卡包，稳步补强费用曲线。`
    : `标准遭遇战，胜利获得 ${normalBudget} 预算并三选一单卡补强（战后不再自动回血，续航依靠营地与构筑）。`;
  const eliteNodeDesc = isV2
    ? `高风险精英强敌，胜利获得 ${eliteBudget} 预算、双卡联动包，并在奖励池中保证提供核心「${theme.terminology.relicName}」候选，带来流派质变。`
    : `高风险精英强敌，胜利除了卡包外必得一件「${theme.terminology.relicName}」，带来质变被动。`;
  const campNodeDesc = challengeMode === 'zero_downtime'
    ? '二选一整备（零停机禁回血）：升级一张核心卡牌，或精简一张拖节奏的基础牌。'
    : `三选一整备：回复 ${ascRules.campHeal} 点可用性${ascensionLevel < 2 ? '（高阶略降）' : ''}、升级一张核心卡牌，或精简一张拖节奏的基础牌。`;
  const quizRuleDesc = isV2
    ? `已装配插件全程自动触发并在顶部脉冲提示；选牌默认附带 1 次免费重随（第 2 次消耗 ${PAID_REROLL_COST} 预算），战后 10 秒排障微挑战答对额外获得 +${QUIZ_CORRECT_BUDGET} 预算。`
    : '已装配插件全程自动触发并在顶部脉冲提示；战后 10 秒排障微挑战答对额外回血并送 1 次免费重随。';
  return (
    <div className="guide-shell">
      <div className="segmented guide-tabs" role="tablist" aria-label="玩法与状态图解分页">
        {GUIDE_TABS.map(item => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-pressed={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="guide-scroll" role="tabpanel">
        {tab === 'basics' && (
          <div className="guide-section-stack">
            <section className="guide-block">
              <div className="guide-block-head">
                <h3>回合基本节奏</h3>
                <small>每回合算力上限 +1（最高 10），合理分配出牌、英雄技能与随从交换。</small>
              </div>
              <ol className="guide-rhythm" aria-label="回合节奏步骤">
                <li><b>01</b><span>回满算力并抽牌</span></li>
                <li><b>02</b><span>出牌或施放英雄技能</span></li>
                <li><b>03</b><span>指挥节点攻防解场</span></li>
                <li><b>04</b><span>点击结束回合</span></li>
              </ol>
            </section>

            {hasSystemLoad({ rulesVersion }) && <section className="guide-block">
              <div className="guide-block-head">
                <h3>系统负载与满载熔断</h3>
                <small>开战初始 {getInitialLoadValue(challengeMode)} 点（范围 0～10）；手打任意牌 +2，英雄技能 −3，未满载回合末 −1。</small>
              </div>
              <ol className="guide-rhythm" aria-label="系统负载区间">
                <li><b>0～5</b><span>稳定区：自由部署与蓄力</span></li>
                <li><b>6～9</b><span>高负载：每回合首次激活职业特性</span></li>
                <li><b>10</b><span>满载：仍可继续行动或斩杀</span></li>
                <li><b>熔断</b><span>满载结束回合受 {getMeltdownDamage(challengeMode)} 点伤并重置为 2</span></li>
              </ol>
              {onResetOnboarding && (
                <div className="guide-onboarding-reset">
                  <small>{replayed ? '已重置局内渐进式引导，下次遇到对应节点时将再次提示。' : '需要再次体验分步局内提示？'}</small>
                  <button type="button" onClick={() => { onResetOnboarding(); setReplayed(true); }}>{replayed ? '已重置引导' : '重看局内引导'}</button>
                </div>
              )}
            </section>}

            <section className="guide-block">
              <div className="guide-block-head">
                <h3>双端核心手势速查</h3>
                <small>所有展开的轻预览卡都支持「再点同一目标」或点击空白处直接收起。</small>
              </div>
              <div className="guide-gesture-grid">
                <article className="guide-gesture-card">
                  <div className="guide-stage stage-hand" aria-hidden="true">
                    <span className="mini-fan-card f-left" />
                    <span className="mini-fan-card f-active"><b>1</b></span>
                    <span className="mini-fan-card f-right" />
                  </div>
                  <div className="guide-gesture-copy">
                    <h4>手牌滑选与出牌</h4>
                    <p><strong>手机：</strong>按住手牌左右滑动快速切牌并看轻预览，向上划出直接出牌；轻点任意手牌固定预览（指向性牌可在预览卡点击「选目标施放」）。</p>
                    <p><strong>桌面：</strong>悬停看牌，左键拿起或拖动出牌，右键固定预览。</p>
                  </div>
                </article>

                <article className="guide-gesture-card">
                  <div className="guide-stage stage-power" aria-hidden="true">
                    <span className="mini-quick-pill"><BoltIcon size={13} />点击施放</span>
                    <span className="mini-power-orb"><BoltIcon size={16} /></span>
                  </div>
                  <div className="guide-gesture-copy">
                    <h4>双方英雄技能</h4>
                    <p><strong>点击直接施放：</strong>轻点己方技能图标即可施放（不可用时自动提示原因并展开说明）。</p>
                    <p><strong>统一查看详情：</strong>手机长按双方技能图标（0.3 秒）、桌面悬停或右键，统一展开技能卡与原理；敌方技能图标也兼容轻点查看。</p>
                  </div>
                </article>

                <article className="guide-gesture-card">
                  <div className="guide-stage stage-unit" aria-hidden="true">
                    <span className="mini-board-chip is-ready"><b>2</b><i>1</i></span>
                    <span className="mini-aim-line" />
                    <span className="mini-board-chip is-target"><b>3</b><i>2</i></span>
                  </div>
                  <div className="guide-gesture-copy">
                    <h4>场上随从攻防与查原理</h4>
                    <p><strong>发起攻击：</strong>轻点或拖动泛翡翠绿光的己方随从，瞄准敌方目标（红框）即可攻击，瞄准时实时预演双方损血。</p>
                    <p><strong>原地查词条：</strong>长按场上任意随从（0.3 秒）直接展开详情卡，不误触攻击。</p>
                  </div>
                </article>

                <article className="guide-gesture-card">
                  <div className="guide-stage stage-hero" aria-hidden="true">
                    <span className="mini-speech-pill">稳住，能翻盘</span>
                    <span className="mini-hero-hex"><b>30</b></span>
                  </div>
                  <div className="guide-gesture-copy">
                    <h4>英雄与 Boss 头像互动</h4>
                    <p><strong>短点头像：</strong>触发随当前血量与局势变化的情绪气泡与语音彩蛋，快速连点会升级吐槽。</p>
                    <p><strong>长按头像（0.35 秒）：</strong>查看角色流派定位、Boss 二阶段机制与后端知识档案。</p>
                  </div>
                </article>
              </div>
            </section>
          </div>
        )}

        {tab === 'hand' && (
          <div className="guide-section-stack">
            <section className="guide-block">
              <div className="guide-block-head">
                <h3>实时外圈状态光（与稀有度严格解耦）</h3>
                <small>外圈呼吸光只在当前可打出时点亮；算力不足或条件未满足时保持安静，避免误判。</small>
              </div>
              <div className="guide-specimen-grid cols-2">
                <article className="guide-specimen-card">
                  <div className="guide-mini-card is-playable">
                    {playableSample.artPath && <img src={playableSample.artPath} alt="" decoding="async" />}
                    <b className="mini-cost">1</b>
                    <span className="mini-name">{playableSample.name}</span>
                  </div>
                  <div>
                    <h4 className="tone-emerald">翡翠绿外圈呼吸光 · 可立即打出</h4>
                    <p>当前算力充足且满足场地与目标条件，拖动上场或点选即可立即打出。</p>
                  </div>
                </article>

                <article className="guide-specimen-card">
                  <div className="guide-mini-card is-combo">
                    {comboSample.artPath && <img src={comboSample.artPath} alt="" decoding="async" />}
                    <b className="mini-cost">1</b>
                    <span className="mini-name">{comboSample.name}</span>
                  </div>
                  <div>
                    <h4 className="tone-amber">炽琥珀金外圈光 · 连击 / 协同已激活</h4>
                    <p>可打出且已满足连击、空场护盾或场面减费等额外加成，与翡翠绿互斥，提示最佳出牌时机。</p>
                  </div>
                </article>
              </div>
            </section>

            <section className="guide-block">
              <div className="guide-block-head">
                <h3>费用变化、过载债务与升级标识</h3>
                <small>直接看清每张牌的真实成本与强化状态。</small>
              </div>
              <div className="guide-specimen-grid cols-3">
                <article className="guide-specimen-card vertical">
                  <div className="guide-mini-card">
                    {playableSample.artPath && <img src={playableSample.artPath} alt="" decoding="async" />}
                    <b className="mini-cost is-discounted">0</b>
                    <span className="mini-name">减费状态</span>
                  </div>
                  <div>
                    <h4>亮绿费用数字</h4>
                    <p>因营地升级、场面协同或插件效果而低于基础费用。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-mini-card is-rare-frame">
                    {overloadSample.artPath && <img src={overloadSample.artPath} alt="" decoding="async" />}
                    <b className="mini-cost">3</b>
                    <em className="mini-overload">+1</em>
                    <span className="mini-name">{overloadSample.name}</span>
                  </div>
                  <div>
                    <h4>紫色 +N 过载角标</h4>
                    <p>打出后下回合锁定 N 点算力，爆发前留意下回合衔接。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-mini-card is-upgraded">
                    {comboSample.artPath && <img src={comboSample.artPath} alt="" decoding="async" />}
                    <b className="mini-cost is-discounted">1</b>
                    <em className="mini-upgrade-mark"><SparkleIcon size={10} />+</em>
                    <span className="mini-name">强化牌 +</span>
                  </div>
                  <div>
                    <h4>金边 + 升级卡</h4>
                    <p>营地或事件强化后的版本，属性更高或费用更低，带流光扫影。</p>
                  </div>
                </article>
              </div>
            </section>

            <section className="guide-block">
              <div className="guide-block-head">
                <h3>四级稀有度卡框与宝石</h3>
                <small>稀有度仅由卡框金属质感、侧翼、顶冠与底部宝石表达，不与外圈战斗状态光混淆。</small>
              </div>
              <div className="guide-rarity-grid">
                {raritySamples.map(item => (
                  <article key={item.rarity} className={`guide-rarity-item rarity-${item.rarity}`}>
                    <div className={`guide-rarity-swatch rarity-${item.rarity}`}>
                      {item.card.artPath && <img src={item.card.artPath} alt="" decoding="async" />}
                      <span className="guide-rarity-gem" aria-hidden="true" />
                    </div>
                    <h4>{item.label}</h4>
                    <p>{item.desc}</p>
                  </article>
                ))}
              </div>
            </section>
          </div>
        )}

        {tab === 'board' && (
          <div className="guide-section-stack">
            <section className="guide-block">
              <div className="guide-block-head">
                <h3>行动资格与目标锁定</h3>
                <small>通过外圈光色和亮度一眼区分谁能出击、谁在待命。</small>
              </div>
              <div className="guide-specimen-grid cols-3">
                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo is-playable">
                    {playableSample.artPath && <img src={playableSample.artPath} alt="" decoding="async" />}
                    <span className="u-atk"><SwordIcon size={11} />2</span>
                    <span className="u-hp"><HeartIcon size={11} />1</span>
                  </div>
                  <div>
                    <h4 className="tone-emerald">可攻击（翡翠绿光）</h4>
                    <p>本回合可发动攻击；带「突袭」的随从入场当回合即可攻击敌方随从，不可直击敌方英雄。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo is-asleep">
                    {tauntSample.artPath && <img src={tauntSample.artPath} alt="" decoding="async" />}
                    <span className="u-atk"><SwordIcon size={11} />1</span>
                    <span className="u-hp"><HeartIcon size={11} />3</span>
                  </div>
                  <div>
                    <h4>待命 / 已行动（微暗）</h4>
                    <p>刚入场未带突袭，或本回合已完成攻击的随从整体略微压暗，下回合自动恢复就绪。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo is-target">
                    {comboSample.artPath && <img src={comboSample.artPath} alt="" decoding="async" />}
                    <span className="u-atk"><SwordIcon size={11} />3</span>
                    <span className="u-hp"><HeartIcon size={11} />2</span>
                  </div>
                  <div>
                    <h4 className="tone-danger">合法目标（绯红锁定）</h4>
                    <p>拖动攻击或指向指令时，所有可合法选中的敌我目标都会亮起绯红瞄准环。</p>
                  </div>
                </article>
              </div>
            </section>

            <section className="guide-block">
              <div className="guide-block-head">
                <h3>护盾、嘲讽与冻结状态覆层</h3>
                <small>三种关键战场状态各用独立几何形状与色温区分，交战前一目了然。</small>
              </div>
              <div className="guide-specimen-grid cols-3">
                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo is-taunt">
                    {tauntSample.artPath && <img src={tauntSample.artPath} alt="" decoding="async" />}
                    <span className="u-atk"><SwordIcon size={11} />1</span>
                    <span className="u-hp"><HeartIcon size={11} />3</span>
                  </div>
                  <div>
                    <h4>嘲讽 · 纹章浮雕盾框</h4>
                    <p>敌方存在嘲讽节点时，所有攻击必须优先击破嘲讽目标。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo is-shield">
                    {shieldSample.artPath && <img src={shieldSample.artPath} alt="" decoding="async" />}
                    <span className="u-atk"><SwordIcon size={11} />2</span>
                    <span className="u-hp"><HeartIcon size={11} />2</span>
                  </div>
                  <div>
                    <h4 className="tone-amber">护盾 · 暖香槟金穹顶</h4>
                    <p>紧贴卡框的暖金能量层，完全抵挡下一次任意点数伤害并碎裂。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo is-frozen">
                    {shieldSample.artPath && <img src={shieldSample.artPath} alt="" decoding="async" />}
                    <span className="u-atk"><SwordIcon size={11} />2</span>
                    <span className="u-hp"><HeartIcon size={11} />2</span>
                  </div>
                  <div>
                    <h4 className="tone-ice">冻结 · 冰蓝棱晶覆层</h4>
                    <p>被冻结的单位跳过下一次攻击回合；部分控制指令对冻结目标伤害翻倍。</p>
                  </div>
                </article>
              </div>
            </section>

            <section className="guide-block">
              <div className="guide-block-head">
                <h3>战场战术徽标与攻血读数</h3>
                <small>亡语、光环与属性增益直接印在场上单位卡面，换怪解场无需逐张点开确认。</small>
              </div>
              <div className="guide-specimen-grid cols-3">
                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo">
                    {deathSample.artPath && <img src={deathSample.artPath} alt="" decoding="async" />}
                    <span className="u-emblem-slot"><EmblemGlyph kind="deathrattle" /></span>
                    <span className="u-atk"><SwordIcon size={11} />3</span>
                    <span className="u-hp"><HeartIcon size={11} />3</span>
                  </div>
                  <div>
                    <h4>亡语 · 紫金双菱徽标</h4>
                    <p>带有阵亡效果（召唤、群伤、回血或护甲），击杀前注意连锁结算。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo">
                    {auraSample.artPath && <img src={auraSample.artPath} alt="" decoding="async" />}
                    <span className="u-emblem-slot"><EmblemGlyph kind="aura" /></span>
                    <span className="u-atk"><SwordIcon size={11} />2</span>
                    <span className="u-hp"><HeartIcon size={11} />3</span>
                  </div>
                  <div>
                    <h4>光环 · 青金准星徽标</h4>
                    <p>只要该节点存活就会持续为友方提供属性光环，通常值得优先处理。</p>
                  </div>
                </article>

                <article className="guide-specimen-card vertical">
                  <div className="guide-unit-demo is-damaged">
                    {playableSample.artPath && <img src={playableSample.artPath} alt="" decoding="async" />}
                    <span className="u-atk is-buffed"><SwordIcon size={11} />4</span>
                    <span className="u-hp is-wounded"><HeartIcon size={11} />1</span>
                  </div>
                  <div>
                    <h4>亮绿增益 / 绯红受损</h4>
                    <p>攻击或血量高于基础值时显示亮绿；生命受损呈绯红，残血单位会冒出告警火星。</p>
                  </div>
                </article>
              </div>
            </section>
          </div>
        )}

        {tab === 'campaign' && (
          <div className="guide-section-stack">
            <section className="guide-block">
              <div className="guide-block-head">
                <h3>{isV2 ? '十层星图核心节点' : '十层星图五大节点'}</h3>
                <small>{isV2 ? '沿亮起连线规划每幕路线，在战斗、市场补给、实验室定制、营地整备与诊断间权衡收益。' : '沿亮起连线规划每幕路线，在战斗成长、营地整备与架构诊断间平衡血线。'}</small>
              </div>
              <div className="guide-node-grid">
                <article className="guide-node-item">
                  <span className="guide-node-badge type-battle"><BattleSwordsIcon size={18} /></span>
                  <div><h4>{theme.terminology.mapNodeLabels.battle}</h4><p>{battleNodeDesc}</p></div>
                </article>
                <article className="guide-node-item">
                  <span className="guide-node-badge type-elite"><EliteSkullIcon size={18} /></span>
                  <div><h4>{theme.terminology.mapNodeLabels.elite}</h4><p>{eliteNodeDesc}</p></div>
                </article>
                <article className="guide-node-item">
                  <span className="guide-node-badge type-camp"><CampFireIcon size={18} /></span>
                  <div><h4>{theme.terminology.mapNodeLabels.camp}</h4><p>{campNodeDesc}</p></div>
                </article>
                <article className="guide-node-item">
                  <span className="guide-node-badge type-event"><EventOrbIcon size={18} /></span>
                  <div><h4>{theme.terminology.mapNodeLabels.event} / 告警诊断台</h4><p>{isV2 ? '在资源市场、架构实验室与决策事件间取舍，或在「线上告警诊断台」定位根因，赢取预算与先手优势。' : '在架构取舍中换取收益，或在「线上告警诊断台」结合监控信号定位根因，赢取下一战先手优势。'}</p></div>
                </article>
                <article className="guide-node-item">
                  <span className="guide-node-badge type-boss"><BossCrownIcon size={18} /></span>
                  <div><h4>{theme.terminology.mapNodeLabels.boss}</h4><p>第 10 层终极决战，击败即可通关当前战役并解锁更高压测等级与后续章节。</p></div>
                </article>
              </div>
            </section>

            <section className="guide-block">
              <div className="guide-block-head">
                <h3>高阶实战规则</h3>
                <small>掌握这些隐性边界，能帮你更从容地拿下深渊与高阶压测。</small>
              </div>
              <div className="guide-rules-grid">
                <article className="guide-rule-card">
                  <h4><DeckIcon size={15} />牌库耗尽与疲劳递增</h4>
                  <p>牌库抽空后，每次抽牌都会承受递增疲劳伤害（1、2、3…），请控制过牌节奏避免自伤。</p>
                </article>
                <article className="guide-rule-card">
                  <h4><BossCrownIcon size={15} />Boss 半血二阶段过载</h4>
                  <p>终局 Boss 生命跌破阶段阈值后会触发过载横幅、切换高压配乐并升级英雄技能，压血前预留解牌。</p>
                </article>
                <article className="guide-rule-card">
                  <h4><SparkleIcon size={15} />{theme.terminology.relicName}与战后微挑战</h4>
                  <p>{quizRuleDesc}</p>
                </article>
                <article className="guide-rule-card">
                  <h4><CompassIcon size={15} />压测等级（L0 - L5）</h4>
                  <p>每次通关解锁下一压测等级，逐步强化敌方血量、精英起始算力与回血压缩，记录各职业最高战绩。</p>
                </article>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export function GuideModal({ theme, initialTab = 'basics', rulesVersion = CURRENT_RULES_VERSION, ascensionLevel = 0, challengeMode, onResetOnboarding, onClose }: { theme: ThemePack; initialTab?: GuideTab; rulesVersion?: RulesVersion; ascensionLevel?: number; challengeMode?: ChallengeModeId; onResetOnboarding?: () => void; onClose: () => void }) {
  return (
    <Modal wide className="guide-panel" title="玩法与状态图解" onClose={onClose}>
      <GuideContent theme={theme} initialTab={initialTab} rulesVersion={rulesVersion} ascensionLevel={ascensionLevel} challengeMode={challengeMode} onResetOnboarding={onResetOnboarding} />
    </Modal>
  );
}
