import { preloadScene } from './sceneAssets';
import { sharedSound } from '../renderer/Sound';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  BOSS_VARIANTS_BY_ID,
  CAMPAIGNS,
  CHALLENGE_MODES,
  CHALLENGE_MODES_BY_ID,
  CURRENT_RULES_VERSION,
  getDailyChallengeSpec,
  getDefaultLoadoutId,
  getLoadoutsForClass,
  isLoadoutUnlocked,
  LOADOUTS_BY_ID,
  MAX_ASCENSION_LEVEL,
  type CampaignId,
  type ChallengeModeId,
  type HeroClassId,
  type LoadoutId,
  type NewRunOptions,
  type RunState,
} from '../engine';
import { getHeroClassPresentation, getRelicPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import { Modal } from './Modal';
import { NewRunIcon, CheckIcon, LockIcon } from './Icons';
import { campaignUnlocked, loadCampaignProgress } from './campaignStore';
import { loadClassRecords } from './ascensionStore';
import { loadChallengeRecords } from './challengeStore';
import { loadDailyRecords } from './dailyStore';

const classes = ['concurrency', 'resilience', 'ops'] as const;
const rules = [
  '全体敌方英雄额外获得 3 点可用性',
  '营地恢复降至 7 点',
  '精英战起始算力增加 1 点',
  '架构师可用性上限降至 26 点',
  '最终 Boss 再增加 6 点可用性，60% 可用性时进入第二阶段',
];

export type RunStartRequest = NewRunOptions & { seed?: number };

export function RunSetupModal({ theme, savedRun, highest, debug = false, eco = false, voice = true, onStart, onClose }: {
  theme: ThemePack; savedRun: RunState | null; highest: number; debug?: boolean; eco?: boolean; voice?: boolean; onStart: (options: RunStartRequest) => void; onClose: () => void;
}) {
  const [setupMode, setSetupMode] = useState<'standard' | 'daily'>('standard');
  const [classId, setClassId] = useState<HeroClassId>('concurrency');
  const [loadoutId, setLoadoutId] = useState<LoadoutId>('concurrency_default');
  const [level, setLevel] = useState(0);
  const [challengeMode, setChallengeMode] = useState<ChallengeModeId | undefined>(undefined);
  const [campaignId, setCampaignId] = useState<CampaignId>('campaign_genesis');
  const [progress] = useState(loadCampaignProgress);
  const [classRecords] = useState(loadClassRecords);
  const [challengeRecords] = useState(loadChallengeRecords);
  const [dailyRecords] = useState(loadDailyRecords);
  const [dailySpec, setDailySpec] = useState(() => getDailyChallengeSpec());
  const setupScrollRef = useRef<HTMLDivElement>(null);

  const switchSetupMode = (next: 'standard' | 'daily') => {
    setSetupMode(next);
    if (setupScrollRef.current) setupScrollRef.current.scrollTop = 0;
  };

  useEffect(() => {
    const syncDaily = () => {
      const fresh = getDailyChallengeSpec();
      setDailySpec(prev => (prev.date === fresh.date ? prev : fresh));
    };
    const timer = setInterval(syncDaily, 15000);
    document.addEventListener('visibilitychange', syncDaily);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', syncDaily);
    };
  }, []);

  useEffect(() => {
    sharedSound.stopVoice();
    return () => sharedSound.stopVoice();
  }, []);
  useEffect(() => preloadScene({ scene: 'setup', classId: setupMode === 'daily' ? dailySpec.classId : classId, theme, run: null, battle: null, voice, eco }),
    [theme, classId, setupMode, dailySpec.classId, eco, voice]);

  const selectClass = (next: HeroClassId) => {
    setClassId(next);
    setLoadoutId(getDefaultLoadoutId(next));
    sharedSound.playVoice(next, 'select', 150, true);
  };

  const classLoadouts = getLoadoutsForClass(classId);
  const campaign = theme.campaigns[campaignId];
  const hero = getHeroClassPresentation(theme, classId, CURRENT_RULES_VERSION, loadoutId);
  const relic = getRelicPresentation(theme, hero.starterRelicId, CURRENT_RULES_VERSION);
  const resume = savedRun && savedRun.status !== 'victory' && savedRun.status !== 'defeat';

  const dailyCampaign = theme.campaigns[dailySpec.campaignId];
  const dailyHero = getHeroClassPresentation(theme, dailySpec.classId, CURRENT_RULES_VERSION, dailySpec.loadoutId);
  const dailyLoadout = LOADOUTS_BY_ID[dailySpec.loadoutId];
  const dailyRelic = getRelicPresentation(theme, dailyLoadout.starterRelicId, CURRENT_RULES_VERSION);
  const dailyVariant = dailySpec.bossVariantId ? BOSS_VARIANTS_BY_ID[dailySpec.bossVariantId] : undefined;
  const dailyChallenge = dailySpec.challengeMode ? CHALLENGE_MODES_BY_ID[dailySpec.challengeMode] : undefined;
  const dailyRec = dailyRecords[dailySpec.date];

  const activeClass = setupMode === 'daily' ? dailySpec.classId : classId;
  const activeAccent = setupMode === 'daily' ? dailyCampaign.themeColor : campaign.themeColor;

  return <Modal wide className="setup-panel" title="出征配置" onClose={onClose}><div className="run-setup" style={{ '--campaign-accent': activeAccent, '--class-color': { concurrency: '#55dfff', resilience: '#6aeda9', ops: '#d6adff' }[activeClass] } as CSSProperties}>
    <div className="setup-mode-tabs" role="tablist" aria-label="征程模式">
      <button type="button" role="tab" aria-selected={setupMode === 'standard'} className={setupMode === 'standard' ? 'active' : ''} onClick={() => switchSetupMode('standard')}>
        标准与挑战征程
      </button>
      <button type="button" role="tab" aria-selected={setupMode === 'daily'} title={`每日固定种子 · ${dailySpec.date}`} className={setupMode === 'daily' ? 'active' : ''} onClick={() => switchSetupMode('daily')}>
        每日种子 · {dailySpec.date.slice(5)}
      </button>
    </div>
    <div ref={setupScrollRef} className="setup-scroll">
      {setupMode === 'daily' ? (
        <section className="daily-challenge-card" aria-label="每日挑战配置">
          <div className="daily-card-head">
            <span className="eyebrow">UTC+8 DAILY RUN · {dailySpec.date}</span>
            <h2>每日固定种子挑战</h2>
            <p>所有玩家在相同规则版本下获得完全一致的地图、发牌与遭遇序列，可反复冲击更优战绩。</p>
          </div>
          <div className="daily-spec-grid">
            <div><small>指定战役</small><strong>{dailyCampaign.chapterTag} · {dailyCampaign.name}</strong></div>
            <div><small>流派与配置</small><strong>{dailyHero.title} · {dailyLoadout.name}</strong></div>
            <div><small>首领形态</small><strong>{dailyVariant ? dailyVariant.badge : '标准首领形态'}</strong></div>
            <div><small>挑战法则</small><strong>{dailyChallenge ? dailyChallenge.name : '标准规则（无额外词缀）'}</strong></div>
          </div>
          <article className="architect-bio" aria-live="polite">
            <div className="architect-portrait">
              <img src={dailyHero.bodyArtPath ?? dailyHero.avatarPath} alt=""/>
              <b>{dailyHero.name} · {dailyLoadout.name}</b>
              <span>{dailyVariant ? dailyVariant.summary : dailyCampaign.stageFocus}</span>
              <p className="architect-strategy">{dailyChallenge ? dailyChallenge.summary : dailyHero.strategyDescription}</p>
            </div>
            <p><strong>技能 · {dailyHero.heroPowerName}</strong> {dailyHero.heroPowerDesc}</p>
            <p><strong>插件 · {dailyRelic.name}</strong> {dailyRelic.rulesText}</p>
            <p><strong>高负载 · {dailyHero.loadTrait.name}</strong> {dailyHero.loadTrait.shortDesc}</p>
          </article>
          <div className="daily-record-bar">
            {dailyRec ? (
              <>
                <b>今日最佳：{dailyRec.best.won ? '已通关' : `第 ${dailyRec.best.layer} 层`}</b>
                <span>尝试 {dailyRec.attempts} 次 · 精英 {dailyRec.best.elitesDefeated} · 总回合 {dailyRec.best.totalTurns} · 剩余生命 {dailyRec.best.remainingHp}</span>
              </>
            ) : (
              <span>今日尚未挑战 · 每日模式授予当日配置的临时使用权限，不修改普通解锁记录；跨日续玩成绩仍归属开局日。</span>
            )}
          </div>
        </section>
      ) : <>
        <section className="chapter-picker">
          <h2>选择战役</h2>
          <div className="campaign-grid" role="group" aria-label="选择战役">
            {CAMPAIGNS.map(def => {
              const chapter = theme.campaigns[def.id], unlocked = campaignUnlocked(def.id, progress, debug);
              return <button key={def.id} className={`campaign-choice ${unlocked ? '' : 'locked'}`}
                style={{ '--chapter-accent': chapter.themeColor } as CSSProperties}
                disabled={!unlocked} aria-pressed={campaignId === def.id} onClick={() => setCampaignId(def.id)}>
                <small>{chapter.chapterTag} · {def.layers} 层
                  {!unlocked ? <LockIcon size={12}/> : progress[def.id] && <CheckIcon size={13}/>}
                </small>
                <strong>{chapter.name}</strong>
                {!unlocked && <small>{chapter.unlockHint}</small>}
                {debug && !campaignUnlocked(def.id, progress) && <small>调试模式临时解锁</small>}
              </button>;
            })}
          </div>
          <div className="chapter-brief" aria-live="polite">
            <b>{campaign.stageFocus}</b>
            <span>{campaign.learningGoals.slice(0, 2).join(' · ')}</span>
            {progress[campaignId] && <span>已通关 {progress[campaignId].clears} 次 · 最快 {progress[campaignId].fastestTurns ?? '待记录'} 回合 · 50% 概率遭遇首领变体</span>}
          </div>
        </section>
        <section className="architect-picker">
          <h2>架构师流派与开局配置</h2>
          <div className="architects" role="group" aria-label="架构师流派">
            {classes.map(id => <button key={id} className={`class-choice ${classId === id ? 'selected' : ''}`}
              aria-pressed={classId === id} onClick={() => selectClass(id)}>
              <img src={theme.heroClasses[id].avatarPath} alt=""/>
              <span>{theme.heroClasses[id].title}</span>
            </button>)}
          </div>
          <div className="loadout-picker" role="group" aria-label="开局配置">
            {classLoadouts.map(lo => {
              const unlocked = isLoadoutUnlocked(lo.id, classRecords, debug);
              return <button key={lo.id} type="button" className={`loadout-choice ${loadoutId === lo.id ? 'selected' : ''} ${unlocked ? '' : 'locked'}`}
                disabled={!unlocked} aria-pressed={loadoutId === lo.id} onClick={() => setLoadoutId(lo.id)}>
                <strong>{!unlocked && <LockIcon size={12}/>}{lo.name}</strong>
                <small>{unlocked ? `技能：${lo.heroPowerName}` : lo.unlockHint}</small>
              </button>;
            })}
          </div>
          <article className="architect-bio" aria-live="polite">
            <div className="architect-portrait">
              <img key={classId} src={hero.bodyArtPath ?? hero.avatarPath} alt=""/>
              <b>{classId === 'concurrency' ? '高并发调度流' : hero.name} · {LOADOUTS_BY_ID[loadoutId].name}</b>
              <span>{hero.tagline}</span>
              <p className="architect-strategy">{hero.strategyDescription}</p>
            </div>
            <p><strong>技能 · {hero.heroPowerName}</strong> {hero.heroPowerDesc}</p>
            <p><strong>插件 · {relic.name}</strong> {relic.rulesText}</p>
            <p><strong>高负载 · {hero.loadTrait.name}</strong> {hero.loadTrait.shortDesc}</p>
          </article>
        </section>
        <section className="challenge-picker">
          <div>
            <h2>挑战模式（可选单选）</h2>
            <small>{challengeMode ? '挑战模式独立计分，不授予普通征程的进阶压测解锁' : '默认标准规则，可启用 1 项专项极限规则'}</small>
          </div>
          <div className="challenge-options" role="group" aria-label="挑战模式">
            <button type="button" aria-pressed={challengeMode === undefined} className={challengeMode === undefined ? 'selected' : ''} onClick={() => setChallengeMode(undefined)}>
              <strong>标准规则</strong>
              <small>正常记录战役与压测解锁</small>
            </button>
            {CHALLENGE_MODES.map(mode => {
              const rec = challengeRecords[mode.id];
              return <button key={mode.id} type="button" aria-pressed={challengeMode === mode.id} className={challengeMode === mode.id ? 'selected' : ''} onClick={() => setChallengeMode(mode.id)}>
                <strong>{mode.name}{rec && rec.clears > 0 && <CheckIcon size={12}/>}</strong>
                <small>{mode.summary}</small>
              </button>;
            })}
          </div>
        </section>
        <section className="ascension-control"><div><h2>进阶压测</h2><small>{highest === MAX_ASCENSION_LEVEL ? "全部解锁" : `最高 L${highest} · 逐阶通关解锁`}</small></div><div className="ascension-levels" role="group" aria-label="压测等级">{Array.from({ length: MAX_ASCENSION_LEVEL + 1 }, (_, n) => <button key={n} disabled={n > highest} aria-pressed={n === level} title={n > highest ? `通关压测 L${n - 1} 解锁` : `选择压测 L${n}`} onClick={() => setLevel(n)}>{n > highest && <LockIcon size={13}/>}<span>L{n}</span></button>)}</div><ul className="ascension-rules">{level === 0 ? <li>{challengeMode === 'tight_budget' ? '预算紧缩征程 · 30 点可用性，营地恢复 8 点，起始预算 0（普通战 2 预算、市场商品与删牌 +1）。' : challengeMode === 'zero_downtime' ? '零停机征程 · 30 点可用性，禁止英雄生命恢复（营地与事件回血均禁用），起始预算 2。' : challengeMode === 'extreme_load' ? '极限压测征程 · 30 点可用性，营地恢复 8 点，起始预算 2，开战负载 5 且满载熔断 5 点伤。' : '标准征程 · 30 点可用性，营地恢复 8 点，起始预算 2，战后不自动回血。'}</li> : rules.slice(0, level).map((rule, index) => <li key={rule}><span>L{index + 1}</span>{rule}</li>)}</ul></section>
      </>}
    </div><footer className="setup-footer">
    {resume && <p className="save-warning">{savedRun.status === 'reward' ? `当前征程第 ${savedRun.stage}/${Math.max(...savedRun.map.nodes.map(n => n.layer))} 层仍有未领取的战利品。开启后覆盖此征程并放弃未领奖励，学习图鉴与压测解锁进度继续保留。` : `已有第 ${savedRun.stage}/${Math.max(...savedRun.map.nodes.map(n => n.layer))} 层征程。开启后覆盖此征程，学习图鉴与压测解锁进度继续保留。`}</p>}
    <button onClick={onClose}>返回</button>
    {setupMode === 'daily' ? (
      <button className="primary launch" aria-label={`开始每日挑战 · ${dailySpec.date}`} onClick={() => {
        const latest = getDailyChallengeSpec();
        if (latest.date !== dailySpec.date) {
          setDailySpec(latest);
          return;
        }
        onStart({
          seed: latest.seed,
          campaignId: latest.campaignId,
          classId: latest.classId,
          loadoutId: latest.loadoutId,
          bossVariantId: latest.bossVariantId ?? null,
          challengeMode: latest.challengeMode,
          dailyDate: latest.date,
          ascensionLevel: 0,
        });
      }}><span className="button-shine" aria-hidden="true"/><NewRunIcon/>出征每日挑战 · {dailySpec.date}</button>
    ) : (
      <button className="primary launch" aria-label={`出征 · ${campaign.name} · ${theme.heroClasses[classId].name} · L${level}`} onClick={() => onStart({
        campaignId,
        classId,
        loadoutId,
        ...(challengeMode ? { challengeMode } : {}),
        ascensionLevel: level,
      })}><span className="button-shine" aria-hidden="true"/><NewRunIcon/>出征 · {campaign.chapterTag} · {LOADOUTS_BY_ID[loadoutId].name} · L{level}{challengeMode ? ` · ${CHALLENGE_MODES_BY_ID[challengeMode].name}` : ''}</button>
    )}
    </footer>
  </div></Modal>;
}
