import { useEffect, useState } from 'react';
import { CARDS_BY_ID, getEnemyNextIntent, reduceBattle, type PlayerAction } from '../engine';
import { createPuzzle, PUZZLES, puzzleActions } from '../engine/puzzles';
import { sharedSound } from '../renderer/Sound';
import { preloadScene } from './sceneAssets';
import type { ThemePack } from '../themes/types';
import { BossCutscene, type BossCutsceneRequest } from './BossCutscene';
import { HeartIcon, ArmorIcon, SwordIcon, HomeIcon, RefreshIcon, ChevronRightIcon, CheckIcon } from './Icons';
import './puzzles.css';

const lessons = [
  { name: '破锁', hint: '先让攻击最高的单位行动。它被冻住后，另外两位依然可以攻击。',
    insight: '打破循环等待的关键是释放占用的资源。先用掉即将被冻结的攻击机会，就能避免整条链路停住。' },
  { name: '双主', hint: '让一个单位先攻击，等两个嘲讽出现，再打出群体伤害。',
    insight: '出现双主时，清理旧副本还要配合仲裁。先看清分裂产生的两个目标，再一次清除它们。' },
  { name: '洪峰', hint: '转阶段会立即造成 2 点伤害。先打出手牌获得护甲，再进攻。',
    insight: '容量要在洪峰到来前预留。先准备足够的缓冲，才能承受流量突增。' },
  { name: '反制', hint: '先用只有 1 点生命的单位进攻，再用群体伤害清掉嘲讽，最后让其余两位进攻。',
    insight: '当系统可能过载时，优先完成最容易中断的任务。保留后续处理能力，才能完成恢复。' },
] as const;

interface Props { theme: ThemePack; quality: 'high' | 'eco'; onClose: () => void }

/** 仅保留本次练习进度，既不载入也不更新征程和学习存档。 */
export default function PuzzleRoom({ theme, quality, onClose }: Props) {
  const [cut, setCut] = useState<BossCutsceneRequest | null>(null);
  const [index, setIndex] = useState(0);
  const [cleared, setCleared] = useState<number[]>([]);
  const [attempt, setAttempt] = useState(0);
  const restart = () => setAttempt(v => v + 1);
  const select = (i: number) => { if (i !== index) { setIndex(i); restart(); } };
  return <main className="puzzle-room" style={{ backgroundImage: 'linear-gradient(#040912b8, #050a13ed), url(' + theme.scenes.boardDesktop + ')' }}>
    <header className="puzzle-nav" inert={!!cut}>
      <button onClick={onClose} aria-label="返回首页"><HomeIcon/></button>
      <nav aria-label="选择排障残局">{lessons.map(({ name }, i) =>
        <button key={name} aria-pressed={index === i} onClick={() => select(i)}>
          {cleared.includes(i) ? <CheckIcon size={14}/> : <small>0{i + 1}</small>}{name}
        </button>)}</nav>
      <button onClick={restart} aria-label="重试本关"><RefreshIcon/></button>
    </header>
    <Practice key={attempt} cut={cut} setCut={setCut} index={index} theme={theme} quality={quality} onClose={onClose}
      onWin={() => setCleared(old => old.includes(index) ? old : [...old, index])}
      onRetry={restart} onNext={() => select((index + 1) % PUZZLES.length)}/>
  </main>;
}

function Practice({ index, cut, setCut, theme, quality, onWin, onNext, onRetry, onClose }: Props & {
  cut: BossCutsceneRequest | null; setCut: (request: BossCutsceneRequest | null) => void;
  index: number; onWin: () => void; onNext: () => void; onRetry: () => void;
}) {
  const [state, setState] = useState(() => createPuzzle(PUZZLES[index]));
  const [hint, setHint] = useState(false);
  const [effect, setEffect] = useState('');
  const boss = theme.encounters[state.encounterId];
  const lesson = lessons[index], { player, enemy } = state;
  const { attacks, card } = puzzleActions(state);
  const won = state.winner === 'player';
  const done = state.phase === 'ended' || (!card && !attacks.some(Boolean));
  const warning = getEnemyNextIntent(state);
  const guard = enemy.board.find(u => u.hasTaunt);
  useEffect(() => {
    sharedSound.setBattleIntensity('boss');
    sharedSound.setAmbience('battle');
    sharedSound.playVoice(state.encounterId, 'intro');
    const audio = sharedSound.getSettings();
    const stopPreload = preloadScene({
      scene: 'battle', theme, run: null, battle: state,
      voice: audio.voiceEnabled && audio.voiceVolume > 0, eco: quality === 'eco',
    });
    return () => { stopPreload?.(); sharedSound.stopVoice(); sharedSound.setAmbience('home'); sharedSound.setBattleIntensity('normal'); };
  }, []);
  function move(action: PlayerAction) {
    if (cut || done) return;
    const result = reduceBattle(state, action);
    setState(result.state);
    sharedSound.play(action.type === 'ATTACK' ? 'attack' : CARDS_BY_ID[player.hand[0].defId].type === 'unit' ? 'playUnit' : 'playSpell');
    const change = result.events.find(e => e.type === 'BOSS_PHASE_SHIFT');
    if (change?.phaseTwoStyle) {
      sharedSound.setBattleIntensity('boss_phase2');
      setCut({ encounterId: change.encounterId, phaseTwoStyle: change.phaseTwoStyle, adaptiveMode: change.adaptiveMode });
    }
    if (result.state.winner === 'player') { onWin(); sharedSound.play('victory'); }
    const unitName = (uid: string) => {
      const found = [...state.player.board, ...state.enemy.board, ...result.state.player.board, ...result.state.enemy.board].find(u => u.uid === uid);
      return found ? (theme.cards[found.defId]?.name ?? '节点') : '节点';
    };
    setEffect(result.events.flatMap(e => {
      if (e.type === 'UNIT_FROZEN') return [unitName(e.unitUid) + '被冻结'];
      if (e.type === 'ARMOR_GAINED') return [(e.side === 'enemy' ? '敌方' : '我方') + '护甲 +' + e.amount];
      if (e.type === 'DAMAGE_DEALT') {
        const who = e.target.kind === 'hero' ? (e.target.side === 'enemy' ? '首领' : '我方') : unitName(e.target.uid);
        return [who + '受到 ' + e.amount + ' 点伤害'];
      }
      if (e.type === 'UNIT_DIED') return [(theme.cards[e.defId]?.name ?? '节点') + '被清除'];
      return [];
    }).join(' · ') || '行动完成');
  }
  return <>
    <section className="puzzle-stage" inert={!!cut}>
      <article className="puzzle-opponent">
        <img src={boss.bodyArtPath ?? boss.avatarPath} alt=""/>
        <div><small>排障残局　/　一回合内击败首领</small>
          <h1>{boss.name}</h1>
          <b><HeartIcon size={18}/>{enemy.hp}　<ArmorIcon size={18}/>{enemy.armor}</b>
          <p>{state.enemyPhaseTwoTriggered ? boss.phaseTwoQuote : boss.introQuote}</p>
        </div>
      </article>
      {done ? <article className={'puzzle-result ' + (won ? 'won' : '')} role="status">
        <h2>{won ? '排障成功' : state.winner === 'enemy' ? '防线失守' : '行动已用尽'}</h2>
        <small>{effect}</small>
        <p>{won ? lesson.insight : lesson.hint}</p>
        <div><button onClick={onRetry}>再试一次</button>
          {won && <button className="primary" onClick={index < lessons.length - 1 ? onNext : onClose}>
            {index < lessons.length - 1 ? '下一关' : '返回首页'}<ChevronRightIcon size={16}/></button>}
        </div>
      </article> : <>
        <article className="puzzle-warning" aria-live="polite">
          <b>{warning.kind === 'phase2' ? warning.label : guard ? '嘲讽拦截 · ' + enemy.board.length + ' 个守卫' : '二阶段 · 继续进攻'}</b>
          <p>{warning.kind === 'phase2' ? warning.detail : guard
            ? card ? '攻击会优先打向 2/2 嘲讽单位。用群体伤害清除守卫，再攻击首领。' : '群体伤害已用尽，守卫会拦截进攻。可重试本关，等守卫出现再出牌。' : effect || '继续进攻完成终结。'}</p>
          {hint && <p className="puzzle-hint-box"><strong>解题提示：</strong>{lesson.hint}</p>}
        </article>
        <div className="puzzle-status">
          <span><HeartIcon size={16}/>我方 {player.hp}<ArmorIcon size={16}/>{player.armor}</span>
          <span>算力 {player.energy}</span>
          <button aria-pressed={hint} onClick={() => setHint(!hint)}>{hint ? '收起提示' : '解题提示'}</button>
        </div>
        <div className="puzzle-moves">
          {player.board.map((unit, i) => {
            const action = attacks[i], view = theme.cards[unit.defId];
            return <button key={unit.uid} disabled={!action} onClick={() => action && move(action)}>
              <img src={view.artPath} alt=""/>
              <small className="puzzle-card-name">第 {i + 1} 位 · {view.name}</small>
              <span><SwordIcon size={16}/>{unit.attack} <HeartIcon size={16}/>{unit.health}</span>
              <b>{unit.frozenTurns ? '已冻结' : !action ? '已行动' : guard ? '攻击守卫' : '攻击首领'}</b>
            </button>;
          })}
          {player.hand.map(item => {
            const view = theme.cards[item.defId];
            return <button className="puzzle-skill" key={item.uid} disabled={!card} onClick={() => card && move(card)}>
              <img src={view.artPath} alt=""/>
              <small className="puzzle-card-name">{view.name}</small>
              <span>{view.shortEffect || view.rulesText}</span><b>打出手牌</b>
            </button>;
          })}
        </div>
        <small className="puzzle-foot">点击卡牌行动 · 随时重试 · 练习不影响征程</small>
      </>}
    </section>
    {cut && <BossCutscene theme={theme} quality={quality} request={cut} onComplete={() => setCut(null)}/>}
  </>;
}
