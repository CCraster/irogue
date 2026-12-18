import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { publicPosition, type TacticalAdvice } from '../engine/advisor';
import { getRulesVersion } from '../engine/rules';
import type { BattleState, PlayerAction, Target } from '../engine/types';
import { getHeroClassPresentation } from '../themes/formatCard';
import { badgePosition, ADVISOR_HIT_SIZE, centeredUnitPositions, type BoardLayout, type Point, type Rect } from '../renderer/Layout';
import type { BoardApp } from '../renderer/BoardApp';
import type { ThemePack } from '../themes/types';
import { AdvisorAstrolabeIcon } from './Icons';
import { ToggleSwitch } from './ToggleSwitch';
import './advisor.css';

interface Props {
  board: Pick<BoardApp, 'layout'>;
  state: BattleState;
  theme: ThemePack;
  stable: boolean;
  /** 预览和快放只收起建议卡，英雄旁的星盘与已完成的推演继续保留。 */
  covered: boolean;
  clearPreview: () => void;
  enabled: boolean;
  toggle: (enabled: boolean) => void;
}

type Mark = Rect & { angle?: number; round?: boolean };

function area(point: Point, width: number, height: number, round = false): Mark {
  return { x: point.x - width / 2, y: point.y - height / 2, width, height, round };
}

/** 与 Pixi 共用实际卡槽、扇形手牌和安全区。遮罩仅描边，不接收触控。 */
export function advisorMarks(layout: BoardLayout, state: BattleState, action: PlayerAction): Mark[] {
  const l = layout;
  const locate = (target: Target) => {
    if (target.kind === 'hero') {
      const d = l.heroRadius * 2 + 8;
      return area(target.side === 'enemy' ? l.enemyHero : l.playerHero, d, d, true);
    }
    for (const side of ['player', 'enemy'] as const) {
      const board = state[side].board, index = board.findIndex(unit => unit.uid === target.uid);
      if (index < 0) continue;
      const slots = side === 'player' ? l.playerSlots : l.enemySlots;
      return area(centeredUnitPositions(slots, board.length)[index], l.unitWidth + 4, l.unitHeight + 4);
    }
  };
  if (action.type === 'END_TURN') return [{ ...l.controls, height: 42 }];
  if (action.type === 'USE_HERO_POWER') return [area(l.heroPower, 56, 56, true)];
  const marks: Mark[] = [];
  if (action.type === 'ATTACK') {
    const attacker = locate({ kind: 'unit', uid: action.attackerUid });
    if (attacker) marks.push(attacker);
  } else {
    const card = l.hand[state.player.hand.findIndex(c => c.uid === action.cardUid)];
    if (card) marks.push({ ...area(card, l.handWidth, l.handHeight), angle: card.rotation });
  }
  const target = action.target && locate(action.target);
  if (target) marks.push(target);
  return marks;
}

function describe(state: BattleState, action: PlayerAction, theme: ThemePack) {
  const name = (defId: string) => theme.cards[defId].name;
  if (action.type === 'END_TURN') return '结束回合';
  if (action.type === 'USE_HERO_POWER') return '使用技能「' + getHeroClassPresentation(theme, state.playerClassId ?? 'concurrency', getRulesVersion(state), state.playerLoadoutId).heroPowerName + '」';
  const head = action.type === 'PLAY_CARD'
    ? '打出「' + name(state.player.hand.find(c => c.uid === action.cardUid)!.defId) + '」'
    : '用「' + name(state.player.board.find(c => c.uid === action.attackerUid)!.defId) + '」攻击';
  const target = action.target;
  if (!target) return head;
  const label = target.kind === 'hero' ? (target.side === 'enemy' ? '敌方英雄' : '我方英雄')
    : name([...state.enemy.board, ...state.player.board].find(u => u.uid === target.uid)!.defId);
  return head + (action.type === 'PLAY_CARD' ? '，选中' : '') + label;
}

/** 避开推荐目标、结束回合控制区、双方英雄、手牌扇区与弃牌堆，在三端留白中择优落位。 */
export function placeAdvisorPanel(l: BoardLayout, marks: Mark[], width: number, height: number) {
  const { x, y } = badgePosition(l), inset = l.safeInsets, scale = l.scale;
  const left = inset.left + 9, right = Math.max(left, l.width * scale - inset.right - 9 - width);
  const top = l.hud.height * scale + 6, bottom = Math.max(top, l.height * scale - inset.bottom - 8 - height);
  const scaleRect = (r: Rect, weight: number) => ({
    x: r.x * scale, y: r.y * scale, width: r.width * scale, height: r.height * scale, weight,
  });
  const avoid: Array<Rect & { weight: number }> = [
    ...marks.map(m => scaleRect(m, 10)),
    { ...area({ x, y }, 48, 48), weight: 8 },
    scaleRect(l.controls, 7),
    scaleRect(l.discardPile, 5),
    scaleRect(l.drawPile, 4),
    scaleRect(l.enemyIntent, 4),
    scaleRect({
      x: l.playerHero.x - l.heroRadius - 12,
      y: l.playerHero.y - l.heroRadius - 26,
      width: l.heroRadius * 2 + 24,
      height: l.heroRadius * 2 + 52,
    }, 6),
    scaleRect(area(l.heroPower, 60, 82), 5),
    scaleRect({
      x: l.enemyHero.x - l.heroRadius - 12,
      y: l.enemyHero.y - l.heroRadius - 22,
      width: l.heroRadius * 2 + 24,
      height: l.heroRadius * 2 + 48,
    }, 4),
  ];
  // 按实际手牌包围盒避让，防止展开建议卡遮挡任意一张手牌。
  for (const card of l.hand) {
    avoid.push(scaleRect(area(card, l.handWidth + 8, l.handHeight + 8), 6));
  }
  const ctrlLeft = l.controls.x * scale;
  const handTop = l.handZone.y * scale;
  const centerX = l.center.x * scale;
  const centerY = l.center.y * scale;
  const heroLabelTop = (l.playerHero.y - l.heroRadius - 26) * scale;
  const xs = [
    ctrlLeft - width - 14,
    x - width - 18,
    centerX - width / 2,
    left,
    right,
  ];
  const ys = [
    l.portrait ? heroLabelTop - height - 10 : handTop - height - 10,
    centerY - height / 2,
    y - height - 32,
    top,
    bottom,
  ];
  const candidates = ys.flatMap(cy => xs.map(cx => ({
    left: Math.round(Math.max(left, Math.min(cx, right))),
    top: Math.round(Math.max(top, Math.min(cy, bottom))),
  })));
  const score = (p: { left: number; top: number }) => {
    const penalty = avoid.reduce((sum, a) => {
      const ox = Math.max(0, Math.min(p.left + width, a.x + a.width + 4) - Math.max(p.left, a.x - 4));
      const oy = Math.max(0, Math.min(p.top + height, a.y + a.height + 4) - Math.max(p.top, a.y - 4));
      return sum + ox * oy * a.weight;
    }, 0);
    // 零冲突时优先靠近星盘按钮，减少视线跳跃。
    const dist = Math.hypot(p.left + width / 2 - x, p.top + height / 2 - y) * 0.01;
    return penalty + dist;
  };
  return candidates.sort((a, b) => score(a) - score(b))[0];
}

export default function TacticalAdvisor({ board, state, stable, covered, clearPreview, enabled, toggle, theme }: Props) {
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState(board.layout);
  const [result, setResult] = useState<{ state: BattleState; advice: TacticalAdvice | null }>();
  const worker = useRef<Worker | null>(null), sequence = useRef(0);
  const cache = useRef(new WeakMap<BattleState, TacticalAdvice | null>());
  const panel = useRef<HTMLElement>(null), root = useRef<HTMLDivElement>(null);
  const playing = state.phase === 'playing' && state.mulliganDone !== false;
  const available = playing && stable && state.activeSide === 'player';
  const advice = enabled && result?.state === state ? result.advice : undefined;

  useLayoutEffect(() => {
    if (!playing) return;
    let frame = 0;
    const sync = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => setLayout(board.layout)); };
    setLayout(board.layout);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => { window.removeEventListener('resize', sync); window.removeEventListener('orientationchange', sync); cancelAnimationFrame(frame); };
  }, [board, playing, state]);
  useEffect(() => () => { worker.current?.terminate(); worker.current = null; }, [enabled]);
  useEffect(() => {
    if (!available || !enabled) return;
    if (cache.current.has(state)) { setResult({ state, advice: cache.current.get(state)! }); return; }
    // 每个不可变战局快照仅发起一次计算。过期结果不能替换下一步的提示。
    const revision = ++sequence.current;
    const fail = (error: unknown) => {
      console.warn('[iRogue] 战术参谋暂时不可用', error);
      worker.current?.terminate(); worker.current = null;
      setResult({ state, advice: null });
    };
    try {
      const engine = worker.current ??= new Worker(new URL('../engine/advisor.worker.ts', import.meta.url), { type: 'module' });
      engine.onerror = fail;
      engine.onmessage = ({ data }: MessageEvent<{ revision: number; advice: TacticalAdvice | null }>) => {
        if (data.revision !== revision) return;
        cache.current.set(state, data.advice);
        setResult({ state, advice: data.advice });
      };
      engine.postMessage({ state: publicPosition(state), revision });
    } catch (error) { fail(error); }
  }, [available, enabled, state]);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOpen(false); } };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', dismiss, true); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  useLayoutEffect(() => { if (covered || !available) setOpen(false); }, [covered, available]);
  const marks = open && available && advice ? advisorMarks(layout, state, advice.action) : [];
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return;
    const pos = placeAdvisorPanel(layout, marks, node.offsetWidth, node.offsetHeight);
    node.style.left = pos.left + 'px'; node.style.top = pos.top + 'px';
  }, [layout, advice, open, available]);
  if (!playing) return null;
  const badge = badgePosition(layout);
  const kind = !enabled ? 'off' : available ? advice?.kind ?? 'standby' : 'standby';
  const title = kind === 'lethal' ? '本回合可斩杀 · ' + advice?.steps + ' 步' : kind === 'boss_hazard' ? '当心首领转阶段' : '建议下一步';
  return <div className="advisor" ref={root} data-kind={kind} data-open={open}>
    <button className="advisor-badge" aria-label="战术参谋" aria-expanded={open} disabled={!available}
      style={{ left: badge.x, top: badge.y, width: ADVISOR_HIT_SIZE, height: ADVISOR_HIT_SIZE }} onClick={() => {
        if (covered) clearPreview();
        if (!enabled) toggle(true);
        setOpen(!open);
      }}>
      <AdvisorAstrolabeIcon className="advisor-dial" size={layout.compactLandscape ? 30 : 32}/>
    </button>
    {marks.map((mark, i) => <i key={i} aria-hidden="true" className="advisor-mark" style={{
      left: mark.x * layout.scale, top: mark.y * layout.scale,
      width: mark.width * layout.scale, height: mark.height * layout.scale,
      transform: 'rotate(' + (mark.angle ?? 0) + 'rad)', borderRadius: mark.round ? '50%' : 10,
    }}/>)}
    {open && <aside className="advisor-panel" ref={panel}>
      <header>战术参谋<ToggleSwitch label="开启战术参谋" checked={enabled} onChange={value => { toggle(value); setOpen(false); }}/></header>
      <div role="status">{advice ? <><small>{title}</small><strong>{describe(state, advice.action, theme)}</strong>
        <p>{advice.reason}</p></> : advice === null ? '暂时无法推演，请继续对战。' : '正在推演…'}</div>
    </aside>}
  </div>;
}
