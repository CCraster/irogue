import { Children, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// 在 Node 中驱动真实组件事件与重渲染；无需浏览器、开发服务器或额外 DOM 依赖。
const hooks = vi.hoisted(() => {
  vi.stubGlobal('window', { location: { search: '?debug=1' } });
  return { slots: [] as unknown[], cursor: 0, effects: [] as (() => void)[] };
});
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useState: <T,>(initial: T | (() => T)) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return [hooks.slots[i], (next: T | ((old: T) => T)) => { hooks.slots[i] = typeof next === 'function' ? (next as (old: T) => T)(hooks.slots[i] as T) : next; }];
  },
  useRef: <T,>(initial: T) => {
    const i = hooks.cursor++;
    if (!(i in hooks.slots)) hooks.slots[i] = { current: initial };
    return hooks.slots[i];
  },
  useCallback: <T,>(callback: T) => callback,
  useLayoutEffect: (effect: () => void) => { hooks.effects.push(effect); },
  useEffect: (effect: () => void) => hooks.effects.push(effect),
}));
import App from '../../App';
import { CAMPAIGNS, CARDS_BY_ID, CURRENT_RULES_VERSION, EVENTS_BY_ID, applyCampHeal, skipReward, pickRewardRelic, resolveBattleOutcome, startCurrentBattle, chooseMapNode, createNewRun, getEventDef, getReleaseDrillTempChoices, getRulesVersion, isRunState, leaveLab, leaveMarket, loadRun, resolveEventChoice, saveRun, type CampaignId, type RunState } from '../../engine';
import { getHeroClassPresentation } from '../../themes/formatCard';
import { getEventPresentation } from '../../themes/formatCard';
import { backendCyberTheme as theme } from '../../themes/backend-cyber';
import { voiceTextsForRole } from '../../renderer/VoicePlayer';
import { sharedSound } from '../../renderer/Sound';
import { RunSetupModal } from '../RunSetupModal';
import { EventView } from '../EventView';
import { MapView } from '../MapView';
import { CodexModal } from '../CodexModal';
import { CampView } from '../CampView';
import { HomeView } from '../HomeView';
import { BattleHUD } from '../BattleHUD';
import { CardInspectModal } from '../CardInspectModal';
import { RewardOverlay } from '../RewardOverlay';
import { MicroButton } from '../MicroButton';
import { createDebugCampaign, createDebugScene } from '../DebugPanel';
import { campaignUnlocked, loadCampaignProgress, recordCampaignClear } from '../campaignStore';
import { beginRunLearning } from '../runLearningStore';
import { battleModifierLabel } from '../battleModifiers';
const noop = vi.fn();
function render<T>(component: () => T): T { hooks.cursor = 0; hooks.effects = []; return component(); }
function reset() { hooks.slots = []; hooks.cursor = 0; hooks.effects = []; }
function elements(tree: ReactNode): ReactElement<Record<string, unknown>>[] {
  return Children.toArray(tree).flatMap(child => isValidElement<Record<string, unknown>>(child) ? [child, ...elements(child.props.children as ReactNode)] : []);
}
function text(tree: ReactNode): string {
  return Children.toArray(tree).map(child => isValidElement<Record<string, unknown>>(child) ? text(child.props.children as ReactNode) : String(child)).join('');
}
function button(tree: ReactNode, label: string) {
  const found = elements(tree).find(el => (el.type === 'button' || el.type === MicroButton) && (el.props['aria-label'] === label || text(el.props.children as ReactNode).includes(label)));
  if (!found) throw Error(`Missing button: ${label}`);
  return found;
}
function click(tree: ReactNode, label: string) { (button(tree, label).props.onClick as () => void)(); }
function props<T>(tree: ReactNode, component: unknown): T {
  const found = elements(tree).find(el => el.type === component);
  if (!found) throw Error('Missing component');
  return found.props as T;
}
function completed(campaignId: CampaignId, seed: number): RunState {
  let run = createNewRun(seed, { campaignId, debug: true });
  while (run.status !== 'victory') {
    const id = run.currentNodeId ? run.map.nodes.find(n => n.id === run.currentNodeId)!.nextIds[0] : run.map.startNodeId;
    run = chooseMapNode(run, id);
    if (run.status === 'in_battle') {
      run = startCurrentBattle(run).run;
      run = resolveBattleOutcome(run, 'player', { playerHp: run.playerHp, turns: 3, cardsPlayed: 4, encounteredCardIds: [] });
      if (run.rewardOffer) { run = skipReward(run); if (run.rewardOffer) run = pickRewardRelic(run, run.rewardOffer.relicIds[0]); }
    } else if (run.status === 'camp') run = applyCampHeal(run);
    else if (run.status === 'market') run = leaveMarket(run);
    else if (run.status === 'lab') run = leaveLab(run);
    else if (run.status === 'event') {
      const def = getEventDef(run.map.nodes.find(n => n.id === id)!.eventId!, getRulesVersion(run));
      const safe = def.options.findIndex(o => o.isOptimalDiagnosis || o.effects.every(e => e.type !== 'remove_card' && e.type !== 'lose_hp' && e.type !== 'spend_budget'));
      const idx = safe < 0 ? 0 : safe;
      const opt = def.options[idx];
      let uid: string | undefined;
      let tempId: string | undefined;
      for (const e of opt.effects) {
        if (e.type === 'remove_chosen_card') uid = run.deck.find(c => c.temporaryBattlesLeft === undefined)?.uid;
        else if (e.type === 'upgrade_chosen_card') uid = run.deck.find(c => !c.upgraded && c.temporaryBattlesLeft === undefined && (e.filter !== 'unit' || CARDS_BY_ID[c.defId].type === 'unit'))?.uid;
        else if (e.type === 'add_timed_effect' && e.requiresTargetCard) uid = run.deck[0]?.uid;
        else if (e.type === 'choose_temp_upgraded_card') tempId = getReleaseDrillTempChoices(run, id)[0];
      }
      run = resolveEventChoice(run, idx, uid, tempId);
    }
  }
  return { ...run, totalBattleTurns: 35 };
}
let values: Map<string, string>;
beforeEach(() => {
  reset(); vi.useFakeTimers(); values = new Map();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
  vi.stubGlobal('window', { location: { search: '?debug=1' }, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('document', { fullscreenElement: null }); vi.stubGlobal('navigator', {});
  vi.spyOn(sharedSound, 'play').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('四大战役出征与解锁', () => {
  it.each(CAMPAIGNS.map(c => c.id))('%s 连同职业和压测完整提交', campaignId => {
    const onStart = vi.fn(), setup = () => RunSetupModal({ theme, savedRun: null, highest: 3, debug: true, onStart, onClose: noop });
    let tree = render(setup); click(tree, theme.campaigns[campaignId].name); tree = render(setup);
    const classes = elements(tree).filter(el => String(el.props.className).startsWith('class-choice'));
    (classes[2].props.onClick as () => void)(); click(tree, 'L2'); tree = render(setup);
    expect((tree.props.children.props.style as Record<string, unknown>)['--campaign-accent']).toBe(theme.campaigns[campaignId].themeColor);
    click(tree, '出征 ·'); expect(onStart).toHaveBeenCalledWith({ campaignId, classId: 'ops', loadoutId: 'ops_default', ascensionLevel: 2 });
    expect(text(tree)).toContain(theme.heroClasses.ops.name);
  });
  it('普通入口深渊锁定，调试入口标明体验解锁，前三章通关后正常开放', () => {
    const setup = (debug = false) => RunSetupModal({ theme, savedRun: null, highest: 0, debug, onStart: noop, onClose: noop });
    let tree = render(() => setup()); expect(button(tree, theme.campaigns.campaign_abyss.name).props.disabled).toBe(true);
    expect(text(tree)).toContain(theme.campaigns.campaign_abyss.unlockHint);
    reset(); tree = render(() => setup(true)); expect(button(tree, theme.campaigns.campaign_abyss.name).props.disabled).toBe(false); expect(text(tree)).toContain('调试模式临时解锁');
    CAMPAIGNS.slice(0, 3).forEach((c, index) => recordCampaignClear(completed(c.id, index)));
    reset(); tree = render(() => setup()); expect(button(tree, theme.campaigns.campaign_abyss.name).props.disabled).toBe(false);
    expect(text(tree)).toContain('已通关 1 次 · 最快 35 回合');
  });
  it.each(CAMPAIGNS.map(c => c.id))('%s 调试地图与诊断房都是合法十层征程', id => {
    for (const diagnostic of [false, true]) {
      const run = createDebugCampaign(id, diagnostic).run!;
      expect(isRunState(run)).toBe(true); expect(run.campaignId).toBe(id); expect(Math.max(...run.map.nodes.map(n => n.layer))).toBe(10);
      if (diagnostic) { expect(run.status).toBe('event'); expect(EVENTS_BY_ID[run.map.nodes.find(n => n.id === run.currentNodeId)!.eventId!].kind).toBe('diagnostic'); }
    }
  });
});

describe('诊断信号与因果结论', () => {
  const diagnosticIds = Object.values(EVENTS_BY_ID).filter(event => event.kind === 'diagnostic').map(event => event.id);
  it.each(diagnosticIds.flatMap(id => [true, false].map(correct => ({ id, correct }))))('$id 正确诊断 $correct 先结算一次，再确认前行', ({ id, correct }) => {
    const run = createDebugCampaign('campaign_genesis', true).run!;
    run.map.nodes.find(node => node.id === run.currentNodeId)!.eventId = id;
    const rv = getRulesVersion(run);
    const presentation = getEventPresentation(theme, id, rv), def = getEventDef(id, rv);
    const index = def.options.findIndex(option => correct ? option.diagnosisTier === 'optimal' || !!option.isOptimalDiagnosis : option.diagnosisTier === 'wrong'), onContinue = vi.fn();
    const onChoice = vi.fn((choice: number) => resolveEventChoice(run, choice));
    const view = () => EventView({ run, theme, quality: 'high', onChoice, onContinue, onKnowledge: noop });
    let tree = render(view); expect(text(tree)).toContain(presentation.diagnostic!.incidentCode);
    expect(text(tree)).toContain(presentation.diagnostic!.severity);
    for (const signal of presentation.diagnostic!.signals) { expect(text(tree)).toContain(signal.metric); expect(text(tree)).toContain(signal.value); }
    for (const option of Object.values(presentation.options)) {
      expect(text(tree)).not.toContain(option.effectSummary);
      expect(text(tree)).not.toContain(option.insightHint);
    }
    const label = presentation.options[def.options[index].id].label;
    click(tree, label); click(tree, label); expect(onChoice).toHaveBeenCalledOnce(); expect(onContinue).not.toHaveBeenCalled();
    tree = render(view); expect(text(tree)).toContain(correct ? '根因命中 · 战术优势与 +2 预算已生效' : '排查偏差 · 零惩罚复盘');
    expect(text(tree)).toContain(presentation.diagnostic!.optimalTip); expect(text(tree)).toContain(presentation.diagnostic!.optimalCodeSnippet);
    const practice = elements(tree).find(el => el.props.className === 'diagnostic-practice')!;
    expect(text(practice)).toContain(presentation.diagnostic!.optimalTip);
    for (const option of Object.values(presentation.options)) expect(text(practice)).not.toContain(option.insightHint);
    expect(presentation.diagnostic!.optimalTip).not.toContain('下一战');
    for (const modifier of onChoice.mock.results[0].value.lastEventOutcome!.appliedModifiers ?? []) expect(text(tree)).toContain(battleModifierLabel(modifier));
    expect(text(tree)).toContain(presentation.options[def.options[index].id].insightHint);
    click(tree, '一键查看原理'); expect(noop).toHaveBeenLastCalledWith(presentation.knowledgeId);
    click(tree, '继续推进星图'); expect(onContinue).toHaveBeenCalledOnce(); expect(onChoice).toHaveBeenCalledOnce();
  });
  it('普通事件的蓝图反馈保留选项延时，离开时清除待执行计时器', () => {
    const run = createDebugScene('event').run!, onChoice = vi.fn((i: number) => resolveEventChoice(run, i));
    const tree = render(() => EventView({ run, theme, quality: 'eco', onChoice, onKnowledge: noop }));
    expect(elements(tree).some(el => el.type === MicroButton && el.props['aria-label'] === '全息蓝图光环')).toBe(true);
    const cleanup = hooks.effects[0]() as unknown as () => void;
    const option = elements(tree).find(el => String(el.props.className).startsWith('decision-card'))!;
    (option.props.onClick as () => void)(); cleanup(); vi.advanceTimersByTime(1000); expect(onChoice).not.toHaveBeenCalled();
  });
});

it('星图焦点高亮相连路线，诊断节点与具体战术优势清晰展示', () => {
  const next = createDebugCampaign('campaign_genesis', true).run!;
  const index = EVENTS_BY_ID[next.map.nodes.find(n => n.id === next.currentNodeId)!.eventId!].options.findIndex(o => o.isOptimalDiagnosis);
  const run = resolveEventChoice(next, index), onNode = vi.fn();
  const view = () => MapView({ run, theme, onNode, onDeck: noop, onCodex: noop, onSettings: noop, onHome: noop, onInspect: noop });
  let tree = render(view); expect(text(tree)).toContain('已激活下战战术优势'); expect(text(tree)).toContain('告警诊断'); expect(text(tree)).toContain('/10 层');
  const available = elements(tree).find(el => String(el.props.className).startsWith('map-node') && !el.props.disabled)!;
  (available.props.onFocus as (e: unknown) => void)({ currentTarget: { matches: () => false } }); tree = render(view);
  expect(elements(tree).some(el => el.props.className === 'route route-focused')).toBe(true);
  (available.props.onClick as () => void)(); expect(onNode).toHaveBeenCalledOnce();
});

it.each(CAMPAIGNS.map(c => c.id))('图鉴战役流程 %s 只呈现对应阶段并统计已掌握进度', id => {
  const entry = Object.values(theme.knowledgeEntries).find(e => id === 'campaign_abyss' || e.campaignId === id)!;
  const view = () => CodexModal({ theme, progress: { [entry.id]: 'mastered' }, onMark: noop, onClose: noop });
  let tree = render(view); click(tree, '战役流程（4 章）'); tree = render(view);
  const stages = elements(tree).find(el => el.props['aria-label'] === '工程全流程阶段')!;
  const buttons = elements(stages).filter(el => el.type === 'button');
  expect(buttons.map(el => text(elements(el).find(child => child.type === 'b')))).toEqual(CAMPAIGNS.map(c => theme.campaigns[c.id].name));
  (buttons[CAMPAIGNS.findIndex(c => c.id === id)].props.onClick as () => void)(); tree = render(view);
  const list = elements(tree).find(el => el.props.className === 'entry-list')!;
  expect(elements(list).filter(el => el.type === 'button')).toHaveLength(Object.values(theme.knowledgeEntries).filter(e => id === 'campaign_abyss' || e.campaignId === id).length);
  expect(text(list)).toContain(entry.title); expect(text(tree)).toContain('掌握 1/');
  click(tree, '易混概念'); tree = render(view); expect(elements(tree).some(el => el.props.className === 'confused-grid')).toBe(true);
  click(tree, '架构支柱（6）'); tree = render(view); expect(elements(tree).some(el => el.props['aria-label'] === '后端知识支柱')).toBe(true);
});

it('战报包含当前战役、十层亲历节点、总回合、新掌握列表和深渊解锁横幅', () => {
  const run = completed('campaign_incident', 33), id = Object.keys(theme.knowledgeEntries)[0];
  run.visitedNodeIds = ['one', 'two']; beginRunLearning(run.seed, {}); recordCampaignClear(run);
  const tree = render(() => RewardOverlay({ run, theme, abyssUnlocked: true, progress: { [id]: 'mastered' }, onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop }));
  for (const content of ['2/10', '总回合数', '35', theme.campaigns[run.campaignId].name, theme.knowledgeEntries[id].title, '全链路架构师深渊已解锁', '各战役通关进度']) expect(text(tree)).toContain(content);
});

it.each(['concurrency', 'resilience', 'ops', 'enemy'] as const)('%s 详情保留技能与二阶段说明，轻拍台词可轮播', kind => {
  const target = { kind: 'hero' as const, side: kind === 'enemy' ? 'enemy' as const : 'player' as const };
  const hero = kind === 'enemy' ? theme.encounters.enc_5_spike : getHeroClassPresentation(theme, kind, CURRENT_RULES_VERSION);
  const view = () => CardInspectModal({ target, classId: kind === 'enemy' ? 'ops' : kind, theme, encounterId: 'enc_5_spike', progress: {}, onMark: noop, onClose: noop });
  let tree = render(view); expect(text(tree)).toContain(hero.heroPowerDesc);
  if (kind === 'enemy') expect(text(tree)).toContain(theme.encounters.enc_5_spike.phaseTwoDesc);
  expect(text(tree)).toContain(hero.tapQuips![0]);
  expect(text(tree)).not.toContain('轻拍头像，听听角色的战局回应。');
  const lines = voiceTextsForRole(kind === 'enemy' ? 'enc_5_spike' : kind);
  expect(lines.length).toBeGreaterThan(20);
  for (let i = 0; i <= lines.length; i++) {
    click(tree, i % 2 ? '更多台词' : '轻拍头像看台词');
    tree = render(view);
    expect(text(tree)).toContain(lines[i % lines.length]);
  }
});

it('全场景装置均可重复轻触，音效、提示过期和原始点击同步执行', () => {
  const scenes = [
    () => HomeView({ theme, savedRun: null, progress: {}, muted: false, quality: 'eco', onMute: noop, onStart: noop, onContinue: noop, onCodex: noop, onSettings: noop, onFullscreen: noop }),
    () => CampView({ run: createDebugScene('camp').run!, theme, quality: 'eco', onHeal: noop, onUpgrade: noop, onRemove: noop }),
    () => EventView({ run: createDebugCampaign('campaign_genesis', true).run!, theme, quality: 'eco', onChoice: (i: number) => resolveEventChoice(createDebugCampaign('campaign_genesis', true).run!, i), onKnowledge: noop }),
    () => RewardOverlay({ run: completed('campaign_genesis', 3), theme, progress: {}, onPack: noop, onRelic: noop, onSkip: noop, onInspect: noop, onMark: noop, onCodex: noop, onHome: noop, onRestart: noop, onReroll: noop, onQuiz: noop }),
    () => { const scene = createDebugScene('battle1'); return BattleHUD({ theme, run: scene.run!, state: scene.battle!, busy: false, review: 0, hint: false, onHint: noop, onHome: noop, onCodex: noop, onInspect: noop, onSkip: noop, onDeck: noop, onHistory: noop, onSettings: noop, onFullscreen: noop }); },
  ];
  for (const scene of scenes) {
    reset(); const devices = elements(render(scene)).filter(el => el.type === MicroButton); expect(devices.length).toBeGreaterThan(0);
    for (const device of devices) {
      reset(); const action = vi.fn(), view = () => MicroButton({ ...props<ComponentProps<typeof MicroButton>>(device, MicroButton), onClick: action });
      let tree = render(view); tree.props.onClick({} as never); tree = render(view); const firstShown = text(tree);
      tree.props.onClick({} as never); tree = render(view);
      const fb = device.props.feedback as string | readonly string[];
      const secondShown = text(tree);
      expect(action).toHaveBeenCalledTimes(2);
      if (Array.isArray(fb)) {
        expect(fb.some(line => secondShown.includes(line))).toBe(true);
        if (fb.length > 1) expect(secondShown).not.toBe(firstShown);
      } else {
        expect(secondShown).toContain(fb);
      }
      vi.advanceTimersByTime(1800); tree = render(view); expect(elements(tree).some(el => el.props.role === 'status')).toBe(Array.isArray(fb) ? fb.length > 0 : !!fb);
      vi.advanceTimersByTime(3200); tree = render(view); expect(elements(tree).some(el => el.props.role === 'status')).toBe(false);
    }
  }
});

it('App 诊断结算后停留结果界面，确认才推进，刷新恢复地图且无法重复结算', () => {
  const run = createDebugCampaign('campaign_genesis', true).run!; saveRun(run);
  let tree = render(App); props<ComponentProps<typeof HomeView>>(tree, HomeView).onContinue(); tree = render(App);
  const event = props<ComponentProps<typeof EventView>>(tree, EventView);
  const next = event.onChoice(0)!; expect(next.status).toBe('map'); tree = render(App);
  expect(props<ComponentProps<typeof EventView>>(tree, EventView).run.status).toBe('event'); expect(loadRun()?.status).toBe('map');
  expect(() => props<ComponentProps<typeof EventView>>(tree, EventView).onChoice(0)).toThrow();
  props<ComponentProps<typeof EventView>>(tree, EventView).onContinue!(); tree = render(App);
  expect(props<ComponentProps<typeof MapView>>(tree, MapView).run).toEqual(next);
  reset(); tree = render(App);
  expect(elements(tree).some(el => el.type === EventView)).toBe(false); expect(props<ComponentProps<typeof MapView>>(tree, MapView).run).toEqual(next);
});

it('App 通关效果解锁深渊并显示横幅，效果重入只累计一次', () => {
  recordCampaignClear(completed('campaign_genesis', 11)); recordCampaignClear(completed('campaign_surge', 22));
  const run = completed('campaign_incident', 33); saveRun(run);
  let tree = render(App);
  // 不执行浏览器生命周期，只触发通关记录 effect。
  const effect = hooks.effects.find(effect => effect.toString().includes('recordCampaignClear'))!;
  effect(); effect(); tree = render(App);
  expect(campaignUnlocked('campaign_abyss', loadCampaignProgress())).toBe(true); expect(loadCampaignProgress().campaign_incident?.clears).toBe(1);
  props<ComponentProps<typeof HomeView>>(tree, HomeView).onContinue(); tree = render(App);
  expect(props<ComponentProps<typeof RewardOverlay>>(tree, RewardOverlay).abyssUnlocked).toBe(true);
});

it('详情从画布当前台词开始展示，下一次轻拍继续使用同一个角色计数', () => {
  const hero = theme.encounters.enc_5_spike;
  const view = () => CardInspectModal({ target: { kind: 'hero', side: 'enemy' }, initialHeroQuip: hero.tapQuips![1], theme, encounterId: 'enc_5_spike', progress: {}, onMark: noop, onClose: noop });
  let tree = render(view); expect(text(tree)).toContain(hero.tapQuips![1]);
  click(tree, text(tree).includes('更多台词') ? '更多台词' : '轻拍头像看台词'); tree = render(view);
  const lines = voiceTextsForRole('enc_5_spike');
  expect(text(tree)).toContain(lines[lines.indexOf(hero.tapQuips![1]) + 1]);
});

it('满血时离开营地要明确确认，取消后仍可选择其他整备方式', () => {
  const run = createDebugScene('camp').run!, onHeal = vi.fn();
  const view = () => CampView({ run, theme, quality: 'eco', onHeal, onUpgrade: noop, onRemove: noop });
  click(render(view), '跳过整备');
  click(render(view), '继续整备');
  expect(onHeal).not.toHaveBeenCalled();
  click(render(view), '跳过整备');
  click(render(view), '确认离开');
  expect(onHeal).toHaveBeenCalledOnce();
});

it('详情两个入口共用全量句池，点击立即显示当前文字且仅播放一次', () => {
  vi.spyOn(sharedSound, 'supportsAudio').mockReturnValue(true);
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockImplementation((_role, _text, _kind, show) => { show?.(1200); return 1200; });
  const id = 'enc_5_spike', lines = voiceTextsForRole(id);
  const target = { kind: 'hero', side: 'enemy' } as const;
  const view = () => CardInspectModal({ target, theme, encounterId: id, progress: {}, onMark: noop, onClose: noop });
  const detail = render(view);
  expect(button(detail, '轻拍头像听台词').props.feedback).toBe('');
  click(detail, '轻拍头像听台词');
  expect(play).toHaveBeenCalledExactlyOnceWith(id, lines[0], 'tap', expect.any(Function));
  expect(text(render(view))).toContain(lines[0]);
  click(render(view), '更多台词');
  expect(play).toHaveBeenLastCalledWith(id, lines[1], 'tap', expect.any(Function));
  expect(text(render(view))).toContain(lines[1]);
  expect(play).toHaveBeenCalledTimes(2);
  const silent = render(() => CardInspectModal({ target, theme, encounterId: id, muted: true, progress: {}, onMark: noop, onClose: noop }));
  expect(button(silent, '轻拍头像看台词').props.feedback).toBe('');
});

it('骑士连点次次出字，切换时无空白帧', () => {
  const play = vi.spyOn(sharedSound, 'playVoiceText').mockImplementation((_role, _text, _kind, show) => { show?.(4100); return 4100; });
  const pool = ['第一句', '第二句'] as const;
  const view = () => MicroButton({ voiceRole: 'knight', feedback: pool });
  render(view).props.onClick({} as never);
  const firstLine = play.mock.calls[0][1] as string;
  expect(pool).toContain(firstLine);
  expect(play).toHaveBeenCalledWith('knight', firstLine, 'tap', expect.any(Function));
  expect(text(render(view))).toContain(firstLine);
  render(view).props.onClick({} as never);
  const secondLine = play.mock.calls[1][1] as string;
  expect(pool).toContain(secondLine);
  expect(secondLine).not.toBe(firstLine);
  expect(text(render(view))).toContain(secondLine);
  vi.advanceTimersByTime(4499);
  expect(text(render(view))).toContain(secondLine);
  vi.advanceTimersByTime(1);
  expect(text(render(view))).toBe('');
});
