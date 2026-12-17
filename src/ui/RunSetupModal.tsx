import { preloadScene } from './sceneAssets';
import { sharedSound } from '../renderer/Sound';
import { useEffect, useState, type CSSProperties } from 'react';
import { CAMPAIGNS, MAX_ASCENSION_LEVEL, type CampaignId, type HeroClassId, type NewRunOptions, type RunState } from '../engine';
import type { ThemePack } from '../themes/types';
import { Modal } from './Modal';
import { NewRunIcon, CheckIcon, LockIcon } from './Icons';
import { campaignUnlocked, loadCampaignProgress } from './campaignStore';
const classes = ['concurrency', 'resilience', 'ops'] as const;
const rules = [
  '全体敌方英雄额外获得 3 点可用性',
  '营地恢复降至 9 点，战后恢复降至 4 点',
  '精英战起始算力增加 1 点',
  '架构师可用性上限降至 26 点',
  '最终 Boss 再增加 6 点可用性，60% 可用性时进入第二阶段',
];
export function RunSetupModal({ theme, savedRun, highest, debug = false, eco = false, voice = true, onStart, onClose }: {
  theme: ThemePack; savedRun: RunState | null; highest: number; debug?: boolean; eco?: boolean; voice?: boolean; onStart: (options: NewRunOptions) => void; onClose: () => void;
}) {
  const [classId, setClassId] = useState<HeroClassId>('concurrency'), [level, setLevel] = useState(0);
  useEffect(() => {
    sharedSound.stopVoice();
    return () => sharedSound.stopVoice();
  }, []);
  useEffect(() => preloadScene({ scene: 'setup', classId, theme, run: null, battle: null, voice, eco }),
    [theme, classId, eco, voice]);
  const [campaignId, setCampaignId] = useState<CampaignId>('campaign_genesis');
  const [progress] = useState(loadCampaignProgress);
  const campaign = theme.campaigns[campaignId];
  const hero = theme.heroClasses[classId];
  const relic = theme.relics[hero.starterRelicId];
  const resume = savedRun && savedRun.status !== 'victory' && savedRun.status !== 'defeat';
  return <Modal wide className="setup-panel" title="出征配置" onClose={onClose}><div className="run-setup" style={{ '--campaign-accent': campaign.themeColor, '--class-color': { concurrency: '#55dfff', resilience: '#6aeda9', ops: '#d6adff' }[classId] } as CSSProperties}>
    <div className="setup-scroll">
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
          {progress[campaignId] && <span>已通关 {progress[campaignId].clears} 次 · 最快 {progress[campaignId].fastestTurns ?? '待记录'} 回合</span>}
        </div>
      </section>
      <section className="architect-picker">
        <h2>架构师流派</h2>
        <div className="architects" role="group" aria-label="架构师流派">
          {classes.map(id => <button key={id} className={`class-choice ${classId === id ? 'selected' : ''}`}
            aria-pressed={classId === id} onClick={() => { setClassId(id); sharedSound.playVoice(id, 'select', 150, true); }}>
            <img src={theme.heroClasses[id].avatarPath} alt=""/>
            <span>{theme.heroClasses[id].title}</span>
          </button>)}
        </div>
        <article className="architect-bio" aria-live="polite">
          <div className="architect-portrait">
            <img key={classId} src={hero.bodyArtPath ?? hero.avatarPath} alt=""/>
            <b>{classId === 'concurrency' ? '高并发调度流' : hero.name}</b>
            <span>{hero.tagline}</span>
            <p className="architect-strategy">{hero.strategyDescription}</p>
          </div>
          <p><strong>技能 · {hero.heroPowerName}</strong> {hero.heroPowerDesc}</p>
          <p><strong>插件 · {relic.name}</strong> {relic.rulesText}</p>
        </article>
      </section>
    <section className="ascension-control"><div><h2>进阶压测</h2><small>{highest === MAX_ASCENSION_LEVEL ? "全部解锁" : `最高 L${highest} · 逐阶通关解锁`}</small></div><div className="ascension-levels" role="group" aria-label="压测等级">{Array.from({ length: MAX_ASCENSION_LEVEL + 1 }, (_, n) => <button key={n} disabled={n > highest} aria-pressed={n === level} title={n > highest ? `通关压测 L${n - 1} 解锁` : `选择压测 L${n}`} onClick={() => setLevel(n)}>{n > highest && <LockIcon size={13}/>}<span>L{n}</span></button>)}</div><ul className="ascension-rules">{level === 0 ? <li>标准征程 · 30 点可用性，营地恢复 12 点，战后恢复 6 点。</li> : rules.slice(0, level).map((rule, index) => <li key={rule}><span>L{index + 1}</span>{rule}</li>)}</ul></section>
    </div><footer className="setup-footer">
    {resume && <p className="save-warning">{savedRun.status === 'reward' ? `当前征程第 ${savedRun.stage}/${Math.max(...savedRun.map.nodes.map(n => n.layer))} 层仍有未领取的战利品。开启后覆盖此征程并放弃未领奖励，学习图鉴与压测解锁进度继续保留。` : `已有第 ${savedRun.stage}/${Math.max(...savedRun.map.nodes.map(n => n.layer))} 层征程。开启后覆盖此征程，学习图鉴与压测解锁进度继续保留。`}</p>}
    <button onClick={onClose}>返回</button><button className="primary launch" aria-label={`出征 · ${campaign.name} · ${theme.heroClasses[classId].name} · L${level}`} onClick={() => onStart({ campaignId, classId, ascensionLevel: level })}><span className="button-shine" aria-hidden="true"/><NewRunIcon/>出征 · {campaign.chapterTag} · {hero.title} · L{level}</button></footer>
  </div></Modal>;
}
