import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { sharedSound } from '../renderer/Sound';
import { GameCard } from './GameCard';
import {
  analyzeDraftOption,
  buildRunStoryRecap,
  CAMPAIGNS,
  CHALLENGE_MODES_BY_ID,
  getAscensionRules,
  getBattleBudgetReward,
  getRulesVersion,
  hasWave1Rules,
  LOADOUTS_BY_ID,
  PAID_REROLL_COST,
  RELICS_BY_ID,
  type RunState,
} from '../engine';
import { getEventPresentation, getHeroClassPresentation, getRelicPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import type { LearningProgress } from '../themes/learningStore';
import type { Inspection, MarkKnowledge } from './state';
import { ManaCurveBar } from './ManaCurveBar';
import { Modal } from './Modal';
import { Scene } from './Scene';
import { TrophyIcon, QuizIcon, RefreshIcon, SparkleIcon, CheckIcon, ChevronRightIcon, RelicIcon, BudgetIcon } from './Icons';
import { MicroButton } from './MicroButton';
import { loadCampaignProgress, type CampaignProgress } from './campaignStore';
import { loadClassRecords } from './ascensionStore';
import { learningChanges, readRunLearning } from './runLearningStore';

const LOOT_MEDAL_QUIPS_V2 = [
  '战利品箱已开启 · 挑一套最契合流派的卡包吧',
  '漂亮收官 · 顺手瞄一眼卡组费用曲线再选牌',
  '答对微挑战还能赚取预算，去市场或实验室继续强化',
  '好牌组是打出来的，也是果断取舍挑出来的',
  '服务稳如磐石 · 领完战利品继续下一层压测',
] as const;
const LOOT_MEDAL_QUIPS_LEGACY = [
  '战利品箱已开启 · 挑一套最契合流派的卡包吧',
  '漂亮收官 · 顺手瞄一眼卡组费用曲线再选牌',
  '答对微挑战还能白赚回血和 1 次免费重随',
  '好牌组是打出来的，也是果断取舍挑出来的',
  '服务稳如磐石 · 领完战利品继续下一层压测',
] as const;
const VICTORY_MEDAL_QUIPS = [
  '十层深渊告破 · 全链路架构师实至名归！',
  '零事故通关 · 这座奖杯刻着你的调度艺术',
  '这波构筑太顶了，Boss 连告警都没来得及发完',
  '奖杯擦得锃亮 · 下一局试试更高压测等级？',
] as const;
const MEDAL_TEASE_QUIPS = [
  '哈哈，奖杯都被你抛光到反光啦！',
  '这波庆功掌声已经传遍整个机房走廊！',
  '得意可以，但下把高难压测可不会手软哦！',
] as const;
const MEDAL_FRENZY_QUIPS = [
  '全员起立鼓掌！正式授予你「机房不败传奇」金色勋章！',
  '再连点奖杯就要触发金色烟花过载啦！',
  '收到收到，你就是今晚最亮的架构指挥官！',
] as const;

const ARCHETYPE_ACCENTS: Record<string, string> = {
  swarm: '#55dfff',
  defense: '#6aeda9',
  control: '#c99eff',
  data: '#f2c46d',
  starter: '#9ec4ea',
};

function computeReportGrade(run: RunState): { rank: 'S' | 'A' | 'B' | 'C'; label: string } {
  if (run.status !== 'victory') return { rank: 'C', label: '复盘蓄势' };
  const hpRatio = run.playerHp / Math.max(1, run.playerMaxHp);
  const asc = run.ascensionLevel ?? 0;
  if (asc >= 2 || hpRatio >= 0.72) return { rank: 'S', label: '零事故架构大师' };
  if (hpRatio >= 0.42) return { rank: 'A', label: '稳健容灾指挥官' };
  return { rank: 'B', label: '极限压测生还者' };
}

export function RewardOverlay({ run, theme, progress, baseline, quality = 'high', onboardingBanner, onPack, onRelic, onSkip, onInspect, onMark, onCodex, onHome, onRestart, onReroll, onQuiz, abyssUnlocked = false, campaignProgress = loadCampaignProgress() }: {
  onboardingBanner?: ReactNode; campaignProgress?: CampaignProgress; abyssUnlocked?: boolean; quality?: 'high' | 'eco'; run: RunState; theme: ThemePack; progress: LearningProgress; baseline?: LearningProgress; onSkip: () => void; onPack: (i: number) => void; onRelic: (id: string) => void; onInspect: (t: Inspection) => void; onMark: MarkKnowledge; onCodex: () => void; onHome: () => void; onRestart: () => void; onReroll: () => void; onQuiz: (correct: boolean) => void;
}) {
  const [opening, setOpening] = useState(0);
  const [medalSpark, setMedalSpark] = useState(0);
  const [quizOpen, setQuizOpen] = useState<boolean | null>(null);
  const [confirmAction, setConfirmAction] = useState<'skip' | 'home' | null>(null);
  const [pickedPackIdx, setPickedPackIdx] = useState<number | null>(null);
  const [pickedRelicId, setPickedRelicId] = useState<string | null>(null);
  const [previewPackIdx, setPreviewPackIdx] = useState<number | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const quizBody = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLElement>(null);
  const packSectionRef = useRef<HTMLDivElement>(null);
  const relicSectionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    screenRef.current?.scrollTo(0, 0);
    setConfirmAction(null); setPickedPackIdx(null); setPickedRelicId(null); setPreviewPackIdx(null); setQuizOpen(null);
  }, [run.currentNodeId, run.status]);
  useEffect(() => { setPreviewPackIdx(null); }, [run.rewardOffer?.rerollCount, run.rewardOffer?.cardPicked]);

  const rv = getRulesVersion(run);
  const isV2 = hasWave1Rules(run);
  const node = run.map.nodes.find(n => n.id === run.currentNodeId), encounter = theme.encounters[node?.encounterId ?? 'enc_1_script'];
  const event = node?.eventId ? getEventPresentation(theme, node.eventId, rv) : undefined;
  const insight = event ? { title: event.title, summary: event.description, keyPoints: Object.values(event.options).map(o => o.insightHint), knowledgeId: event.knowledgeId } : encounter.postBattleInsight;
  const offer = run.rewardOffer, quiz = !event && node?.encounterId ? encounter.postBattleQuiz : null;
  const battleHeal = run.challengeMode === 'zero_downtime' ? 0 : getAscensionRules(run.ascensionLevel ?? 0, rv).battleHeal;
  const battleBudgetGain = getBattleBudgetReward(node?.type ?? 'battle', run.challengeMode);
  const v2RerollCount = offer?.rerollCount ?? 0;
  const canPaidReroll = isV2 && !offer?.cardPicked && v2RerollCount === 1 && !offer?.paidRerollUsed && (run.budget ?? 0) >= PAID_REROLL_COST;
  const canFreeReroll = !offer?.cardPicked && (isV2 ? v2RerollCount === 0 : (offer?.rerollsRemaining ?? 1) > 0);
  const canRerollNow = isV2 ? (canFreeReroll || canPaidReroll) : canFreeReroll;
  const hero = getHeroClassPresentation(theme, run.classId ?? 'concurrency', rv, run.loadoutId), records = loadClassRecords(), initial = baseline ?? readRunLearning(run.seed);
  const loadoutDef = run.loadoutId ? LOADOUTS_BY_ID[run.loadoutId] : undefined;
  const challengeDef = run.challengeMode ? CHALLENGE_MODES_BY_ID[run.challengeMode] : undefined;
  const changes = learningChanges(initial, progress, theme.knowledgeEntries);
  // 胜负声由棋盘负责。只有实际揭示一批新奖励时才开箱。
  const revealed = useRef('');
  useEffect(() => {
    if (run.status === 'victory') {
      // 棋盘离场会清空战斗对白，通关台词由战报接管。
      sharedSound.playCue(run.classId ?? 'concurrency', 'victory_boss', 'event');
      return () => sharedSound.stopCue('event');
    }
    if (run.status !== 'reward' || !offer || offer.cardPicked) return;
    const key = [run.currentNodeId, offer.rerollsRemaining ?? 1].join('/');
    if (revealed.current === key) return;
    revealed.current = key;
    sharedSound.play('chestOpen');
  }, [run.currentNodeId, run.status, run.classId, offer]);
  const legendaryIndex = offer?.cardPacks.findIndex(pack => pack.cardIds.some(id => theme.cards[id]?.rarity === 'legendary')) ?? -1;
  // 只在第一次翻到传说时奏响。答题、悬停及反复敲击勋章不会重启翻牌。
  useEffect(() => {
    if (run.status !== 'reward' || offer?.cardPicked || legendaryIndex < 0) return;
    const delay = quality === 'eco' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 220 + legendaryIndex * 120;
    const timer = setTimeout(() => {
      sharedSound.play('targetLock');
      sharedSound.playCue('system', (offer?.rerollsRemaining ?? 1) > 0 ? 'legendary_drop_1' : 'legendary_drop_2', 'command');
    }, delay);
    return () => clearTimeout(timer);
  }, [run.status, run.currentNodeId, offer?.cardPicked, offer?.rerollCount, legendaryIndex]);
  const campaign = theme.campaigns[run.campaignId], layers = Math.max(...run.map.nodes.map(n => n.layer));
  const storyRecap = !offer ? buildRunStoryRecap(run, {
    campaignName: campaign.name,
    className: hero.name,
    loadoutName: loadoutDef?.name,
    challengeName: challengeDef?.name,
    relicName: id => getRelicPresentation(theme, id, rv)?.name ?? theme.relics[id]?.name ?? id,
  }) : null;
  const copyStoryReport = () => {
    if (!storyRecap) return;
    const done = () => {
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2200);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(storyRecap.copyText).then(done).catch(() => {
        try {
          const area = document.createElement('textarea');
          area.value = storyRecap.copyText;
          document.body.appendChild(area);
          area.select();
          document.execCommand('copy');
          document.body.removeChild(area);
          done();
        } catch { /* ignore */ }
      });
    }
  };
  const burst = () => { setOpening(v => v + 1); sharedSound.haptic('light'); };
  const hasRelicReward = !!offer && offer.relicIds.length > 0;
  const draftRewardName = offer?.draftMode === 'single'
    ? '单卡补强'
    : offer?.draftMode === 'synergy_pack'
      ? '精英联动卡包'
      : '流派卡包';
  const pendingItems: string[] = [];
  if (offer && !offer.cardPicked) pendingItems.push(draftRewardName);
  if (offer && hasRelicReward && !offer.relicPicked) pendingItems.push(theme.terminology.relicName);
  const pendingCount = pendingItems.length;
  const cardCompletesAll = !!offer && (!hasRelicReward || offer.relicPicked);
  const relicCompletesAll = !!offer && offer.cardPicked;
  const previewCardIds = offer && !offer.cardPicked && previewPackIdx !== null
    ? offer.cardPacks[previewPackIdx]?.cardIds
    : undefined;
  const grade = computeReportGrade(run);
  const revealReward = (target: HTMLDivElement | null) => {
    if (!target) return;
    const instant = quality === 'eco' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: instant ? 'instant' : 'smooth', block: 'start' });
  };
  const jumpToPending = () => {
    const target = offer && !offer.cardPicked ? packSectionRef.current : relicSectionRef.current;
    revealReward(target);
  };
  // 仅在玩家刚做出选择时移到下一项。读档、答题、重随都保留当前阅读位置。
  const lastChoice = useRef<'pack' | 'relic' | null>(null);
  useEffect(() => {
    const choice = lastChoice.current;
    lastChoice.current = null;
    if (choice && pendingCount === 1) jumpToPending();
  }, [offer?.cardPicked, offer?.relicPicked, run.currentNodeId, pendingCount]);
  const showQuizBody = quizOpen ?? !!offer?.quizAnswered;
  const quizBenefit = isV2
    ? '答对获得 +1 预算（与领奖顺序无关）'
    : offer?.cardPicked ? '答对恢复 5 点可用性' : '答对恢复 3 点可用性，免费重随 +1';
  useEffect(() => {
    // 只有主动展开后才跟随答题进度滚动，读档不抢焦点。
    if (quizOpen !== true) return;
    const body = quizBody.current;
    const target = body?.querySelector('.quiz-feedback') ?? body;
    target?.scrollIntoView({ block: 'nearest' });
  }, [quizOpen, offer?.quizAnswered]);
  const rerollConvertedNotice = !!run.lastQuizRerollConverted;

  return <main ref={screenRef} className={`reward-screen ${run.status === 'victory' ? 'victorious' : run.status === 'defeat' ? 'defeated' : 'looting'}`}>
    <Scene image={theme.scenes.rewardBg ?? theme.scenes.homeBg} quality={quality} kind="event"/>
    <div key={`${run.currentNodeId}:${opening}`} className="chest-burst" aria-hidden="true"/>
    <div className="reward-stage">
      {offer ? (
        <header className="reward-header loot-pedestal-header">
          <img className="spoils-portrait" src={hero.bodyArtPath ?? hero.avatarPath} alt=""/>
          <div className="pedestal-medal-wrap">
            <i className="pedestal-halo" aria-hidden="true"/>
            <MicroButton className="victory-medal" aria-label="战报勋章" feedback={isV2 ? LOOT_MEDAL_QUIPS_V2 : LOOT_MEDAL_QUIPS_LEGACY} persistKey="loot-medal" teaseFeedback={MEDAL_TEASE_QUIPS} frenzyFeedback={MEDAL_FRENZY_QUIPS} sound="upgrade" onClick={() => setMedalSpark(v => v + 1)}>
              {medalSpark > 0 && <span key={medalSpark} className="medal-starburst" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--ray-angle': `${i * 45}deg` } as CSSProperties}/>)}</span>}
              <TrophyIcon size={42}/>
            </MicroButton>
          </div>
          <span className="eyebrow">STAGE CLEARED / CLAIM YOUR LOOT</span>
          <h1>突破 {encounter.stageLabel}</h1>
          <p className="loot-summary-line">
            <span className="loot-summary-chunk">{battleHeal > 0 ? `${theme.terminology.hpName}恢复 +${battleHeal}（当前 ${run.playerHp}/${run.playerMaxHp}）` : `当前${theme.terminology.hpName} ${run.playerHp}/${run.playerMaxHp}`}</span>
            {isV2 && <span className="loot-summary-chunk"><BudgetIcon size={13}/>预算 +{battleBudgetGain}（当前 {run.budget ?? 0}）</span>}
          </p>
        </header>
      ) : (
        <header className={`reward-header report-triumph-banner ${run.status === 'victory' ? 'is-victory' : 'is-defeat'}`}>
          <div className="report-hero-showcase">
            <img className="report-hero-cutout" src={hero.bodyArtPath ?? hero.avatarPath} alt={hero.name}/>
            <div className={`report-rank-stamp rank-${grade.rank.toLowerCase()}`} aria-label={`战报评级 ${grade.rank}`}>
              <b>{grade.rank}</b>
              <span>{grade.label}</span>
            </div>
          </div>
          <div className="report-hero-copy">
            {run.status !== 'defeat' && (
              <MicroButton className="victory-medal" aria-label="战报勋章" feedback={VICTORY_MEDAL_QUIPS} persistKey="victory-medal" teaseFeedback={MEDAL_TEASE_QUIPS} frenzyFeedback={MEDAL_FRENZY_QUIPS} sound="upgrade" onClick={() => setMedalSpark(v => v + 1)}>
                {medalSpark > 0 && <span key={medalSpark} className="medal-starburst" aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--ray-angle': `${i * 45}deg` } as CSSProperties}/>)}</span>}
                <TrophyIcon size={34}/>
              </MicroButton>
            )}
            <span className="eyebrow">ARCHITECTURE FIELD REPORT{run.dailyDate ? ` · DAILY ${run.dailyDate}` : ''}</span>
            <h1>架构实战战报</h1>
            <p>{run.status === 'victory' ? `${layers} 层突破 · 闯关成功` : '战斗结束 · 重整再出发'} · {campaign.name} · {hero.name}{loadoutDef ? `（${loadoutDef.name}）` : ''}{challengeDef ? ` · ${challengeDef.name}` : ''}</p>
            <p className="report-strategy">{hero.strategyDescription}</p>
          </div>
        </header>
      )}

      {offer ? <>
        <section className="reward-guide-bar" aria-label="战利品领取指引">
          <div className="reward-guide-steps">
            <button onClick={() => revealReward(packSectionRef.current)} className={`reward-step-pill ${offer.cardPicked ? 'done' : 'pending'}`}>{offer.cardPicked ? <CheckIcon size={13}/> : <b>1</b>}{draftRewardName} · {offer.cardPicked ? '已完成' : '待领取'}</button>
            {hasRelicReward && <button onClick={() => revealReward(relicSectionRef.current)} className={`reward-step-pill ${offer.relicPicked ? 'done' : 'pending'}`}>{offer.relicPicked ? <CheckIcon size={13}/> : <b>2</b>}{theme.terminology.relicName} · {offer.relicPicked ? '已装配' : '待装配'}</button>}
          </div>
          <p className="reward-guide-text">{pendingCount === 1
            ? `领取${pendingItems[0]}后自动返回星图。`
            : `任选领取顺序，完成 ${pendingCount} 项后自动返回星图。`}</p>
        </section>

        {onboardingBanner}

        {/* P0-04：微挑战前置折叠条（位于选牌之前），先答题赚取免费重随再挑卡包 */}
        {quiz && run.status === 'reward' && (
          <section className={`post-battle-quiz quiz-collapsible ${showQuizBody ? 'is-open' : ''} ${offer.quizCorrect ? 'quiz-mastered' : ''}`}>
            <button
              type="button"
              className="quiz-toggle-bar"
              aria-expanded={showQuizBody}
              onClick={() => setQuizOpen(!showQuizBody)}
            >
              <span className="quiz-toggle-left">
                <QuizIcon size={18}/>
                <b>战后 10 秒架构排障微挑战</b>
                <small>{offer.quizAnswered
                  ? (offer.quizCorrect
                    ? (isV2 ? '已掌握 · 预算 +1' : rerollConvertedNotice ? '已掌握 · 已补偿恢复 +5 可用性' : '已掌握 · 可用性 +3 · 重随 +1')
                    : '已完成复盘 · 奖励完整保留')
                  : `完全可选 · ${quizBenefit}`}</small>
              </span>
              <span className="quiz-toggle-cta">{showQuizBody ? '收起' : offer.quizAnswered ? '查看解析' : '展开答题'}<ChevronRightIcon size={14}/></span>
            </button>
            {showQuizBody && (
              <div className="quiz-body" ref={quizBody}>
                <p className="muted">{offer.quizAnswered ? '完全可选 · 本次微挑战已结算，奖励已自动生效。' : '答错零惩罚，不影响正常领取下方战利品。'}</p>
                <h3>{quiz.question}</h3>
                <div className="quiz-options">{quiz.options.map(option => (
                  <button key={option.id} className={offer.quizAnswered && option.id === quiz.correctOptionId ? 'quiz-correct' : undefined} disabled={offer.quizAnswered} onClick={() => {
                    const correct = option.id === quiz.correctOptionId;
                    if (correct) { sharedSound.play('upgrade'); sharedSound.haptic('heavy'); } else sharedSound.haptic('light');
                    onQuiz(correct);
                  }}>{offer.quizAnswered && option.id === quiz.correctOptionId && <b>正确答案</b>}{option.text}</button>
                ))}</div>
                {offer.quizAnswered && (
                  <div className="quiz-feedback" role="status">
                    {offer.quizCorrect
                      ? <p className="quiz-stamp"><TrophyIcon size={18}/>{isV2 ? '已掌握 · 获得 +1 预算' : rerollConvertedNotice ? '已掌握 · 已领卡包自动补偿额外 +2 可用性（共 +5）' : '已掌握 · 可用性 +3 · 额外获赠 1 次免费重随'}</p>
                      : <p>本次答案需要调整，奖励完整保留。</p>}
                    <p>{quiz.explanation}</p>
                    <button onClick={() => onInspect({ kind: 'knowledge', knowledgeId: quiz.knowledgeId })}>2 分钟吃透 · 查看深度原理</button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        <div ref={packSectionRef} className={`reward-section ${offer.cardPicked ? 'claimed' : ''}`}>
          <div className="reward-choice-heading">
            <h2>
              选择{draftRewardName}{' '}
              <small>
                {offer.cardPicked
                  ? '已完成'
                  : offer.draftMode === 'single'
                    ? '三选一 · 智能槽位推荐'
                    : offer.draftMode === 'synergy_pack'
                      ? '三选一 · 精英双卡联动'
                      : '三选一'}
              </small>
            </h2>
            <button disabled={!canRerollNow} onClick={() => { burst(); onReroll(); }}>
              <RefreshIcon size={18}/>
              {isV2
                ? (v2RerollCount === 0
                  ? '免费重随 ×1'
                  : v2RerollCount === 1
                    ? (canPaidReroll ? `付费重随 · ${PAID_REROLL_COST} 预算` : `付费重随需 ${PAID_REROLL_COST} 预算`)
                    : '重随已用尽')
                : `免费重随 ×${offer.rerollsRemaining ?? 1}`}
            </button>
          </div>
          {!offer.cardPicked && <ManaCurveBar cards={run.deck} previewCardIds={previewCardIds} rulesVersion={getRulesVersion(run)} compact/>}
          <div
            key={offer.rerollCount ?? 0}
            className={`reward-grid ${offer.draftMode === 'single' ? 'is-single-draft' : ''}`}
            onMouseLeave={() => setPreviewPackIdx(null)}
          >
            {offer.cardPacks.map((pack, index) => {
              const isChosen = offer.cardPicked && pickedPackIdx === index;
              const isOther = offer.cardPicked && pickedPackIdx !== null && pickedPackIdx !== index;
              const isSingle = pack.cardIds.length === 1;
              const insight = analyzeDraftOption(run.deck, pack.cardIds, pack.slotKind, getRulesVersion(run));
              const packLabel = isChosen
                ? <><CheckIcon size={15}/>已收入卡组</>
                : isOther
                  ? '未选择'
                  : offer.cardPicked
                    ? '已完成选牌'
                    : cardCompletesAll
                      ? '收入卡组 · 进入星图'
                      : '收入卡组';
              const packAccent = ARCHETYPE_ACCENTS[pack.archetype] ?? '#d8af6a';
              return (
                <section
                  className={`reward-card pack-card ${isSingle ? 'is-single' : 'is-pack'} ${previewPackIdx === index && !offer.cardPicked ? 'is-previewing' : ''} ${isChosen ? 'chosen' : isOther ? 'unchosen' : ''}`}
                  data-golden={pack.cardIds.some(id => theme.cards[id]?.rarity === 'legendary')}
                  style={{ animationDelay: `${index * 120}ms`, '--pack-accent': packAccent } as CSSProperties}
                  key={`${pack.slotKind ?? pack.archetype}:${index}`}
                  onMouseEnter={() => { if (!offer.cardPicked) setPreviewPackIdx(index); }}
                  onFocus={() => { if (!offer.cardPicked) setPreviewPackIdx(index); }}
                  onTouchStart={() => { if (!offer.cardPicked) setPreviewPackIdx(index); }}
                  onClick={() => { if (!offer.cardPicked) setPreviewPackIdx(index); }}
                >
                  <div className="draft-card-head">
                    <span className={'draft-slot-chip slot-' + pack.slotKind} title={insight.synergyTag}>
                      <span>{insight.slotLabel}</span><span>{theme.terminology.archetypeLabels[pack.archetype].name}</span>
                    </span>
                  </div>
                  <div className="mini-cards">
                    {pack.cardIds.map(id => {
                      const owned = insight.ownedCounts[id] ?? 0;
                      return (
                        <button
                          key={id}
                          className="draft-mini-card-btn"
                          onClick={() => {
                            if (!offer.cardPicked) setPreviewPackIdx(index);
                            onInspect({ kind: 'card', defId: id });
                          }}
                        >
                          {owned > 0 && (
                            <span className="draft-owned-badge" aria-label={`卡组已有 ${owned} 张`}>
                              已有 ×{owned}
                            </span>
                          )}
                          <GameCard theme={theme} defId={id} rulesVersion={getRulesVersion(run)} />
                        </button>
                      );
                    })}
                  </div>
                  <button
                    className={!offer.cardPicked || isChosen ? 'primary' : ''}
                    disabled={offer.cardPicked}
                    aria-pressed={isChosen || undefined}
                    onClick={() => { lastChoice.current = 'pack'; setPickedPackIdx(index); burst(); onPack(index); }}
                  >
                    {isSingle && cardCompletesAll && !offer.cardPicked
                      ? <><span className="action-long">{packLabel}</span><span className="action-short">收入并出发</span></>
                      : packLabel}
                  </button>
                </section>
              );
            })}
          </div>
          {!offer.cardPicked && <div className="reward-skip-row"><button onClick={() => setConfirmAction('skip')}>跳过{draftRewardName}</button></div>}
        </div>

        {hasRelicReward && <div ref={relicSectionRef} className={`reward-section ${offer.relicPicked ? 'claimed' : ''}`}>
          <h2>选择{theme.terminology.relicName} <small>{offer.relicPicked ? '已装配' : '三选一 · 可随时先领'}</small></h2>
          <div className="reward-grid relic-grid">{offer.relicIds.map(id => {
            const isChosen = offer.relicPicked && pickedRelicId === id;
            const isOther = offer.relicPicked && pickedRelicId !== null && pickedRelicId !== id;
            const relicLabel = isChosen ? <><CheckIcon size={15}/>已装配</> : isOther ? '未选择' : offer.relicPicked ? '已完成装配' : relicCompletesAll ? `装配${theme.terminology.relicName} · 进入星图` : `装配${theme.terminology.relicName}`;
            const shortLabel = isChosen ? '已装配' : isOther ? '未选择' : offer.relicPicked ? '已装配' : relicCompletesAll ? '装配并出发' : '装配';
            const isCore = RELICS_BY_ID[id]?.tier === 'core';
            const relicInfo = getRelicPresentation(theme, id, rv);
            return <section className={`reward-card relic-reward ${isCore ? 'is-core-relic' : ''} ${isChosen ? 'chosen' : isOther ? 'unchosen' : ''}`} key={id}>
              <button type="button" className="relic-title" onClick={() => onInspect({ kind: 'relic', relicId: id })}>
                <RelicIcon size={15}/><strong>{relicInfo?.name ?? theme.relics[id].name}</strong>{isCore && <span className="core-relic-tag">核心</span>}<span>详情<ChevronRightIcon size={12}/></span>
              </button>
              <p>{relicInfo?.rulesText ?? theme.relics[id].rulesText}</p>
              <button className={!offer.relicPicked || isChosen ? 'primary' : ''} disabled={offer.relicPicked} aria-pressed={isChosen || undefined} onClick={() => { lastChoice.current = 'relic'; setPickedRelicId(id); burst(); onRelic(id); }} aria-label={typeof relicLabel === 'string' ? relicLabel : '已装配'}>
                <span className="action-long">{relicLabel}</span><span className="action-short">{shortLabel}</span>
              </button>
            </section>;
          })}</div>
        </div>}
      </> : <>
        {abyssUnlocked && <aside className="campaign-unlock-banner"><TrophyIcon/>全链路架构师深渊已解锁 · 全卡池混合挑战已开启</aside>}
        {storyRecap && (
          <section className={`run-story-recap${storyRecap.comebackWin ? ' is-comeback' : ''}`} aria-label="本局构筑复盘">
            <div className="story-recap-head">
              <div>
                <span className="eyebrow">BUILD STORY RECAP</span>
                <h2>本局构筑复盘 · {storyRecap.archetype}</h2>
              </div>
              <div className="story-recap-actions">
                {storyRecap.comebackWin && <span className="story-comeback-badge">绝境逆转</span>}
                <button type="button" className="story-copy-btn" onClick={copyStoryReport}>
                  {copiedReport ? <><CheckIcon size={14}/>已复制战报</> : '复制文字战报'}
                </button>
              </div>
            </div>
            <div className="story-recap-lines">
              {storyRecap.lines.map((line, i) => <p key={i}>{line}</p>)}
            </div>
          </section>
        )}
        <div className="report-stats report-plaques">{[
          ['亲历节点', `${run.visitedNodeIds.length}/${layers}`],
          ['本场出牌', run.lastBattleStats?.cardsPlayed ?? 0],
          ['总回合数', run.totalBattleTurns ?? '旧征程待记录'],
          ['最终卡组', run.deck.length],
          ['图鉴新解锁', initial ? changes.discovered.length : '—'],
        ].map(([label, value]) => <div className="stat-plaque" key={label}><b>{value}</b><span>{label}</span></div>)}</div>
        <section className="report-learning">
          <h2><SparkleIcon/>本局后端知识收获</h2>
          {(['discovered', 'mastered'] as const).map(kind => <div key={kind}>
            <h3>{kind === 'discovered' ? '新解锁知识' : '新掌握知识'}</h3>
            <div className="related-knowledge">
              {changes[kind].map(id => <button key={id} onClick={() => onInspect({ kind: 'knowledge', knowledgeId: id })}>{theme.knowledgeEntries[id].title}</button>)}
              {!changes[kind].length && <p className="muted">{initial ? '本局尚无新增记录' : '缺少本局开始时的记录'}</p>}
            </div>
          </div>)}
        </section>
        <section className="campaign-records">
          <h2>各战役通关进度</h2>
          {CAMPAIGNS.map(def => {
            const record = campaignProgress[def.id];
            return <p key={def.id}><b>{theme.campaigns[def.id].name}</b><span>{record ? `通关 ${record.clears} 次 · 最快 ${record.fastestTurns ?? '待记录'} 回合 · L${record.highestAscension}` : '尚未通关'}</span></p>;
          })}
        </section>
        <section className="class-records">
          <h2>各职业历史最高压测通关等级</h2>
          {(['concurrency', 'resilience', 'ops'] as const).map(id => <p key={id}>
            <b>{theme.heroClasses[id].name}</b>
            <span>{!run.dailyDate && !run.challengeMode && run.status === 'victory' && run.classId === id ? `L${Math.max(records[id] ?? 0, run.ascensionLevel ?? 0)}` : records[id] === undefined ? '尚未通关' : `L${records[id]}`}</span>
          </p>)}
        </section>
        <div className="collected-relics">{run.relicIds.map(id => <button key={id} onClick={() => onInspect({ kind: 'relic', relicId: id })}>
                <RelicIcon size={15}/><strong>{theme.relics[id].name}</strong><span>详情<ChevronRightIcon size={12}/></span>
              </button>)}</div>
      </>}

      <section className="insight">
        <span className="eyebrow">事故复盘</span>
        <h2>{insight.title}</h2>
        <p>{insight.summary}</p>
        <ul>{insight.keyPoints.map(p => <li key={p}>{p}</li>)}</ul>
        <div className="learning-actions">
          <button onClick={() => onInspect({ kind: 'knowledge', knowledgeId: insight.knowledgeId })}>查看深度原理</button>
          <button aria-pressed={progress[insight.knowledgeId] === 'mastered'} onClick={() => onMark(insight.knowledgeId, progress[insight.knowledgeId] === 'mastered' ? 'seen' : 'mastered')}>标记已掌握</button>
        </div>
      </section>

      <footer className="reward-footer">
        {offer ? <button className="primary" onClick={jumpToPending}>去领取战利品（剩余 {pendingCount} 项）<ChevronRightIcon size={14}/></button> : <button className="primary" onClick={onRestart}>再来一局</button>}
        <button onClick={onCodex}>打开{theme.terminology.codexName}</button>
        <button onClick={() => { if (offer && pendingCount > 0) setConfirmAction('home'); else onHome(); }}>{offer ? '暂存并返回主界面' : '返回主界面'}</button>
      </footer>
    </div>

    {confirmAction === 'skip' && <Modal compact title={`确认跳过${draftRewardName}`} onClose={() => setConfirmAction(null)}><div className="inspect-body"><p>跳过后本关{draftRewardName}将直接放弃，仅保留当前卡组{hasRelicReward && !offer?.relicPicked ? `（仍需装配${theme.terminology.relicName}后返回星图）` : '并立即返回星图'}。</p><div className="confirm-actions"><button className="primary" onClick={() => setConfirmAction(null)}>留下来再看看</button><button className="danger" onClick={() => { lastChoice.current = 'pack'; setConfirmAction(null); onSkip(); }}>确认跳过{draftRewardName}</button></div></div></Modal>}
    {confirmAction === 'home' && <Modal compact title="仍有未领取的战利品" onClose={() => setConfirmAction(null)}><div className="inspect-body"><p>当前还有未领取的战利品：<b>{pendingItems.join('、')}</b>。返回主界面会自动暂存本局，稍后点击「继续征程」即可回到这里继续领取。</p><div className="confirm-actions"><button className="primary" onClick={() => setConfirmAction(null)}>留在此页继续领取</button><button onClick={() => { setConfirmAction(null); onHome(); }}>暂存并返回主界面</button></div></div></Modal>}
  </main>;
}
