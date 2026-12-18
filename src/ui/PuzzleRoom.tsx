import { useEffect, useState } from 'react';
import {
  CARDS_BY_ID,
  getCardCost,
  getEnemyNextIntent,
  getHeroPowerCost,
  getRulesVersion,
  hasSystemLoad,
  LOAD_MAX,
  reduceBattle,
  type PlayerAction,
  type Target,
} from '../engine';
import { checkPuzzleOutcome, createPuzzle, getPuzzleLegalMoves, PUZZLES } from '../engine/puzzles';
import { sharedSound } from '../renderer/Sound';
import { preloadScene } from './sceneAssets';
import { formatCard, getHeroClassPresentation } from '../themes/formatCard';
import type { ThemePack } from '../themes/types';
import { BossCutscene, type BossCutsceneRequest } from './BossCutscene';
import { HeartIcon, ArmorIcon, SwordIcon, HomeIcon, RefreshIcon, ChevronRightIcon, CheckIcon, BoltIcon, ShieldIcon } from './Icons';
import './puzzles.css';

interface Props { theme: ThemePack; quality: 'high' | 'eco'; onClose: () => void }

type ArmedSource =
  | { kind: 'attack'; attackerUid: string; actions: Extract<PlayerAction, { type: 'ATTACK' }>[] }
  | { kind: 'card'; cardUid: string; actions: Extract<PlayerAction, { type: 'PLAY_CARD' }>[] };

function sameTarget(a?: Target, b?: Target): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind === 'hero' ? b.kind === 'hero' && a.side === b.side : b.kind === 'unit' && a.uid === b.uid;
}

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
      <nav aria-label="选择排障残局">{PUZZLES.map((puzzle, i) =>
        <button key={puzzle.id} aria-pressed={index === i} onClick={() => select(i)}>
          {cleared.includes(i) ? <CheckIcon size={14}/> : <small>0{i + 1}</small>}{puzzle.name}
        </button>)}</nav>
      <button onClick={restart} aria-label="重试本关"><RefreshIcon/></button>
    </header>
    <Practice key={`${index}:${attempt}`} cut={cut} setCut={setCut} index={index} theme={theme} quality={quality} onClose={onClose}
      onWin={() => setCleared(old => old.includes(index) ? old : [...old, index])}
      onRetry={restart} onNext={() => select((index + 1) % PUZZLES.length)}/>
  </main>;
}

function Practice({ index, cut, setCut, theme, quality, onWin, onNext, onRetry, onClose }: Props & {
  cut: BossCutsceneRequest | null; setCut: (request: BossCutsceneRequest | null) => void;
  index: number; onWin: () => void; onNext: () => void; onRetry: () => void;
}) {
  const puzzle = PUZZLES[index];
  const [state, setState] = useState(() => createPuzzle(puzzle));
  const [armed, setArmed] = useState<ArmedSource | null>(null);
  const [hint, setHint] = useState(false);
  const [effect, setEffect] = useState('');
  const rv = getRulesVersion(state);
  const boss = theme.encounters[state.encounterId];
  const hero = getHeroClassPresentation(theme, state.playerClassId ?? 'concurrency', rv, state.playerLoadoutId);
  const { player, enemy } = state;
  const legalMoves = getPuzzleLegalMoves(puzzle, state);
  const outcome = checkPuzzleOutcome(puzzle, state);
  const won = outcome === 'win';
  const done = outcome !== 'ongoing';
  const warning = getEnemyNextIntent(state);
  const guard = enemy.board.find(u => u.hasTaunt);
  const powerAction = legalMoves.find((a): a is Extract<PlayerAction, { type: 'USE_HERO_POWER' }> => a.type === 'USE_HERO_POWER');
  const endTurnAction = legalMoves.find((a): a is Extract<PlayerAction, { type: 'END_TURN' }> => a.type === 'END_TURN');

  useEffect(() => {
    sharedSound.setBattleTheme(state.encounterId, puzzle.category === 'boss' ? 'boss' : 'normal');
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
    setArmed(null);
    const result = reduceBattle(state, action);
    setState(result.state);
    if (action.type === 'ATTACK') sharedSound.play('attack');
    else if (action.type === 'USE_HERO_POWER') sharedSound.play('heroPower');
    else if (action.type === 'END_TURN') sharedSound.play('endTurn');
    else {
      const card = player.hand.find(c => c.uid === action.cardUid);
      sharedSound.play(card && CARDS_BY_ID[card.defId].type === 'unit' ? 'playUnit' : 'playSpell');
    }
    const change = result.events.find(e => e.type === 'BOSS_PHASE_SHIFT');
    if (change?.phaseTwoStyle) {
      sharedSound.setBattleTheme(state.encounterId, 'boss_phase2');
      setCut({ encounterId: change.encounterId, phaseTwoStyle: change.phaseTwoStyle, adaptiveMode: change.adaptiveMode });
    }
    if (checkPuzzleOutcome(puzzle, result.state) === 'win') { onWin(); sharedSound.play('victory'); }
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
      if (e.type === 'LOAD_CHANGED') return [`负载 ${e.before} 至 ${e.after}`];
      if (e.type === 'LOAD_CLASS_TRIGGERED') return ['触发高载职业收益'];
      if (e.type === 'TRANSACTION_RESOLVED') return [e.outcome === 'commit' ? '事务提交成功' : '满载事务取消'];
      if (e.type === 'LOAD_TRIPPED') return ['满载熔断'];
      if (e.type === 'UNIT_DIED') return [(theme.cards[e.defId]?.name ?? '节点') + '阵亡'];
      return [];
    }).join(' · ') || '行动完成');
  }

  const findArmedAction = (target: Target): PlayerAction | undefined => {
    if (!armed) return undefined;
    return armed.actions.find(a => sameTarget(a.target, target));
  };

  const enemyHeroAction = findArmedAction({ kind: 'hero', side: 'enemy' });
  const hasEnemyHeroTarget = !!enemyHeroAction;

  const triggerAttacker = (unitUid: string) => {
    if (armed?.kind === 'attack' && armed.attackerUid === unitUid) { setArmed(null); return; }
    const acts = legalMoves.filter((a): a is Extract<PlayerAction, { type: 'ATTACK' }> => a.type === 'ATTACK' && a.attackerUid === unitUid);
    if (acts.length === 0) return;
    if (acts.length === 1) { move(acts[0]); return; }
    setArmed({ kind: 'attack', attackerUid: unitUid, actions: acts });
  };

  const triggerCard = (cardUid: string) => {
    if (armed?.kind === 'card' && armed.cardUid === cardUid) { setArmed(null); return; }
    const acts = legalMoves.filter((a): a is Extract<PlayerAction, { type: 'PLAY_CARD' }> => a.type === 'PLAY_CARD' && a.cardUid === cardUid);
    if (acts.length === 0) return;
    if (acts.length === 1) { move(acts[0]); return; }
    setArmed({ kind: 'card', cardUid, actions: acts });
  };

  return <>
    <section className="puzzle-stage" inert={!!cut}>
      <article className={`puzzle-opponent${hasEnemyHeroTarget ? ' is-valid-target' : ''}`}
        onClick={() => enemyHeroAction && move(enemyHeroAction)}>
        <img src={boss.bodyArtPath ?? boss.avatarPath} alt=""/>
        <div><small>排障残局 0{index + 1} / 0{PUZZLES.length} · {puzzle.goalText}</small>
          <h1>{boss.name}</h1>
          <b><HeartIcon size={18}/>{enemy.hp}　<ArmorIcon size={18}/>{enemy.armor}</b>
          <p>{state.enemyPhaseTwoTriggered ? boss.phaseTwoQuote : boss.introQuote}</p>
          {hasEnemyHeroTarget && <button type="button" className="puzzle-target-cta" onClick={e => { e.stopPropagation(); move(enemyHeroAction!); }}>指定目标 · 攻击首领</button>}
        </div>
      </article>
      {done ? <article className={'puzzle-result ' + (won ? 'won' : '')} role="status">
        <h2>{won ? '排障成功' : state.winner === 'enemy' ? '防线失守' : '未达成残局目标'}</h2>
        <small>{effect}</small>
        <p>{won ? puzzle.insight : puzzle.hint}</p>
        <div><button onClick={onRetry}>再试一次</button>
          {won && <button className="primary" onClick={index < PUZZLES.length - 1 ? onNext : onClose}>
            {index < PUZZLES.length - 1 ? '下一关' : '返回首页'}<ChevronRightIcon size={16}/></button>}
        </div>
      </article> : <>
        {enemy.board.length > 0 && <div className="puzzle-enemy-board" aria-label="敌方场上节点">
          {enemy.board.map(unit => {
            const view = theme.cards[unit.defId];
            const targetAct = findArmedAction({ kind: 'unit', uid: unit.uid });
            return <button key={unit.uid} type="button" className={`puzzle-enemy-unit${targetAct ? ' is-valid-target' : ''}`}
              disabled={!targetAct} onClick={() => targetAct && move(targetAct)}>
              <strong>{view?.name ?? unit.defId}</strong>
              <span><SwordIcon size={14}/>{unit.attack} <HeartIcon size={14}/>{unit.health}</span>
              <small>
                {unit.hasTaunt ? '嘲讽 ' : ''}{unit.hasShield ? '护盾 ' : ''}{unit.frozenTurns > 0 ? '冻结' : ''}
                {targetAct ? ' · 点击选定' : ''}
              </small>
            </button>;
          })}
        </div>}
        <article className="puzzle-warning" aria-live="polite">
          <b>{armed ? '请选择合法目标（再次点击已选卡牌取消）' : warning.kind === 'phase2' ? warning.label : guard ? '嘲讽拦截 · ' + enemy.board.length + ' 个敌方节点' : puzzle.category === 'mechanic' ? `机制训练 · ${puzzle.name}` : '二阶段 · 继续进攻'}</b>
          <p>{armed
            ? '高亮卡片或首领为本次行动的合法目标，请自主决定先后与目标选择。'
            : warning.kind === 'phase2'
              ? warning.detail
              : effect || puzzle.goalText}</p>
          {hint && <p className="puzzle-hint-box"><strong>解题提示：</strong>{puzzle.hint}</p>}
        </article>
        <div className="puzzle-status">
          {(() => {
            const playerHeroAction = findArmedAction({ kind: 'hero', side: 'player' });
            return playerHeroAction ? (
              <button type="button" className="puzzle-hero-target is-valid-target" onClick={() => move(playerHeroAction)}>
                <HeartIcon size={16}/>我方 {player.hp}<ArmorIcon size={16}/>{player.armor} · 选为目标
              </button>
            ) : (
              <span><HeartIcon size={16}/>我方 {player.hp}<ArmorIcon size={16}/>{player.armor}</span>
            );
          })()}
          <span>算力 {player.energy}</span>
          {hasSystemLoad(state) && state.load && <span className={`puzzle-load zone-${state.load.value >= LOAD_MAX ? 'full' : state.load.value >= 6 ? 'high' : 'stable'}`}><BoltIcon size={14}/>负载 {state.load.value}/{LOAD_MAX}</span>}
          <button aria-pressed={hint} onClick={() => setHint(!hint)}>{hint ? '收起提示' : '解题提示'}</button>
        </div>
        <div className="puzzle-moves">
          {player.board.map((unit, i) => {
            const acts = legalMoves.filter((a): a is Extract<PlayerAction, { type: 'ATTACK' }> => a.type === 'ATTACK' && a.attackerUid === unit.uid);
            const targetAct = findArmedAction({ kind: 'unit', uid: unit.uid });
            const isArmed = armed?.kind === 'attack' && armed.attackerUid === unit.uid;
            const view = theme.cards[unit.defId];
            return <button key={unit.uid} className={`${isArmed ? 'is-armed' : ''}${targetAct ? ' is-valid-target' : ''}`}
              disabled={!targetAct && acts.length === 0}
              onClick={() => targetAct ? move(targetAct) : triggerAttacker(unit.uid)}>
              <img src={view.artPath} alt=""/>
              <small className="puzzle-card-name"><span className="puzzle-card-slot">第 {i + 1} 位 ·</span><span className="puzzle-card-title">{view.name}</span></small>
              <span><SwordIcon size={16}/>{unit.attack} <HeartIcon size={16}/>{unit.health}{unit.hasShield && <ShieldIcon size={13}/>}</span>
              <b>{targetAct ? '选为目标' : isArmed ? '选目标中' : unit.frozenTurns ? '已冻结' : acts.length === 0 ? '不可攻击' : acts.length > 1 ? '选择攻击目标' : acts[0].target.kind === 'hero' ? '攻击首领' : '攻击节点'}</b>
            </button>;
          })}
          {player.hand.map(item => {
            const acts = legalMoves.filter((a): a is Extract<PlayerAction, { type: 'PLAY_CARD' }> => a.type === 'PLAY_CARD' && a.cardUid === item.uid);
            const isArmed = armed?.kind === 'card' && armed.cardUid === item.uid;
            const view = formatCard(theme, item.defId, item.upgraded, rv, item.labMod);
            const cost = getCardCost(state, 'player', item);
            return <button className={`puzzle-skill${isArmed ? ' is-armed' : ''}`} key={item.uid} disabled={acts.length === 0}
              onClick={() => triggerCard(item.uid)}>
              <img src={view.artPath} alt=""/>
              <small className="puzzle-card-name"><span className="puzzle-card-slot">{cost}费 ·</span><span className="puzzle-card-title">{view.name}</span></small>
              <span>{view.shortEffect || view.rulesText}</span>
              <b>{isArmed ? '选目标中' : acts.length > 1 ? '选目标打出' : '打出手牌'}</b>
            </button>;
          })}
        </div>
        {(powerAction || endTurnAction || puzzle.heroPowerReady) && <div className="puzzle-extra-actions">
          {(powerAction || puzzle.heroPowerReady) && (
            <button type="button" className="puzzle-power-btn" disabled={!powerAction} onClick={() => powerAction && move(powerAction)}>
              <BoltIcon size={15}/> {hero.heroPowerName}（{getHeroPowerCost(state, 'player')}费{hasSystemLoad(state) ? ' · 负载-3' : ''}）
            </button>
          )}
          {endTurnAction && (
            <button type="button" className="primary puzzle-end-turn-btn" onClick={() => move(endTurnAction)}>
              结束回合 · 触发事务结算
            </button>
          )}
        </div>}
        <small className="puzzle-foot">点击单位或手牌自主指定目标 · 随时重试 · 练习不影响征程</small>
      </>}
    </section>
    {cut && <BossCutscene theme={theme} quality={quality} request={cut} onComplete={() => setCut(null)}/>}
  </>;
}
