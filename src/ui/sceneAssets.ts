import { CARDS_BY_ID, CLASS_STARTER_DECK_IDS, ENCOUNTERS_BY_ID, type HeroClassId, type BattleState, type RunState } from '../engine';
import type { ThemePack } from '../themes/types';
import { bgmUrl, sharedSound, type AmbienceScene, type BattleIntensity } from '../renderer/Sound';
import { loadVoiceManifest, voiceLine } from '../renderer/VoicePlayer';
import { limitPreloads, preloadAssets, warmImage, type WarmAsset } from '../renderer/AssetPreloader';

interface SceneOptions {
  scene: 'home' | 'setup' | 'battle' | 'camp' | 'reward' | 'map' | 'event' | 'boot';
  classId?: HeroClassId;
  theme: ThemePack;
  run: RunState | null;
  battle: BattleState | null;
  voice: boolean;
  eco: boolean;
  isBusy?: () => boolean;
}

/** 按当前场景与下一跳可达路径分层预热（hot 立即并发，later 闲时推进），确保切场景与首击零冷顿。 */
export function preloadScene({ scene, classId, theme, run, battle, voice, eco, isBusy }: SceneOptions) {
  if (typeof document === 'undefined') return;
  let cancel: (() => void) | undefined;
  const refresh = () => {
    cancel?.();
    if (document.hidden) return;
    const limited = limitPreloads(eco);
    const hot: WarmAsset[] = [], later: WarmAsset[] = [];
    const addVoice = (target: WarmAsset[], role: string, cues: readonly string[], decodeIfReady = false) => {
      if (!voice) return;
      for (const cue of cues) {
        const line = voiceLine(role, cue);
        if (line) target.push({ url: line.url, load: signal => sharedSound.prefetchVoice(role, cue, signal, decodeIfReady) });
      }
    };
    const addBgm = (target: WarmAsset[], ambience: AmbienceScene, intensity: BattleIntensity = 'normal', encounterId?: string) => {
      const url = bgmUrl(ambience, intensity, encounterId);
      if (url) target.push({ url, load: signal => sharedSound.prefetchAmbience(ambience, intensity, signal, encounterId) });
    };
    const addCoreSfx = (target: WarmAsset[]) => {
      target.push({ url: '/audio/sfx_core_bundle', load: signal => sharedSound.prefetchCoreSfx(signal) });
    };

    if (scene === 'boot') {
      // 开场动画 1 秒内即并行预拉首页骑士全量 10 条台词（约 170 KB）与首页 BGM，消除刷新后首击冷等待。
      if (!limited) {
        addVoice(hot, 'knight', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
        addBgm(later, 'home');
      }
    } else if (scene === 'battle' && battle) {
      const role = battle.playerClassId ?? 'concurrency';
      const encDef = ENCOUNTERS_BY_ID[battle.encounterId];
      addVoice(hot, battle.encounterId, ['intro'], true);
      addVoice(hot, battle.encounterId, ['phase2', 'lowHp', 'skill', 'heavyHit']);
      // 仅起手调度用 DOM 展示前三张牌。恢复战斗时，画布已通过 preloadCardArts 加载整手纹理。
      if (battle.mulliganDone === false) {
        for (const { defId } of battle.player.hand.slice(0, 3)) {
          const art = theme.cards[defId]?.artPath;
          if (art) hot.push(warmImage(art));
        }
      }
      for (const { defId } of battle.player.hand) {
        addVoice(hot, 'card', [defId]);
        if (CARDS_BY_ID[defId]?.type === 'unit') addVoice(hot, 'card_atk', [defId]);
        if (defId.startsWith('spell_')) addVoice(hot, role, [defId.replace(/^spell_/, 'leg_').replace(/_\d+$/, '')]);
      }
      for (const unit of battle.player.board) {
        addVoice(hot, 'card_atk', [unit.defId]);
      }
      if (!limited) {
        addVoice(hot, 'system', ['no_energy', 'board_full', 'invalid_action']);
        addVoice(hot, role, ['skill', 'tap_2', 'tap_3'], true);
        if (encDef?.tier === 'boss') addVoice(later, role, ['victory_boss']);
        const baseIntensity: BattleIntensity = battle.enemyPhaseTwoTriggered
          ? 'boss_phase2'
          : (encDef?.tier === 'boss' || encDef?.hasPhaseTwo ? 'boss' : 'normal');
        addBgm(hot, 'battle', baseIntensity, battle.encounterId);
        if (encDef?.hasPhaseTwo && !battle.enemyPhaseTwoTriggered) {
          addBgm(later, 'battle', 'boss_phase2', battle.encounterId);
        }
        for (const { defId } of battle.player.deck) {
          addVoice(later, 'card', [defId]);
          if (CARDS_BY_ID[defId]?.type === 'unit') addVoice(later, 'card_atk', [defId]);
        }
        addVoice(later, battle.encounterId, ['quip_1', 'quip_2', 'quip_3', 'quip_4', 'quip_5', 'quip_6', 'tease_1', 'tease_2']);
        addVoice(later, role, [
          'emote_steady', 'emote_nice', 'emote_power', 'emote_bring_it', 'banter_reply',
          'tap_4', 'tap_5', 'tap_6', 'tap_7', 'tap_8', 'tap_9', 'tap_10',
          'tease_1', 'tease_2', 'tease_3',
          'sit_hand_stuck_1', 'sit_player_crisis_1', 'sit_enemy_crisis_1', 'sit_player_dominating_1',
          'tac_combo', 'tac_spell', 'tac_defense', 'tac_kill', 'tac_rally', 'tac_end_turn',
        ]);
        addBgm(later, 'map');
      }
    } else if (!limited) {
      if (scene === 'home') {
        // 首页全部 10 句随机首句统一进入 hot，彻底避免抽到 7-10 号台词时回落网络现拉。
        addVoice(hot, 'knight', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], true);
        addVoice(later, 'knight', ['tease_1', 'tease_2', 'tease_3', 'tease_4']);
        addBgm(later, 'home');
        addBgm(later, 'map');
        for (const hero of Object.values(theme.heroClasses)) {
          if (hero.avatarPath) later.push(warmImage(hero.avatarPath));
        }
      }
      if (scene === 'setup' && classId) {
        for (const cue of ['select', 'skill']) {
          for (const role of Object.keys(theme.heroClasses)) addVoice(hot, role, [cue], cue === 'select');
        }
        for (const hero of Object.values(theme.heroClasses)) {
          if (hero.avatarPath) hot.push(warmImage(hero.avatarPath));
        }
        for (const id of CLASS_STARTER_DECK_IDS[classId]) hot.push(warmImage(theme.cards[id].artPath));
        addBgm(later, 'map');
        addCoreSfx(later);
      }
      if (scene === 'camp') {
        addVoice(hot, 'knight', ['camp_upgrade_1', 'camp_heal_1', 'camp_upgrade_2', 'camp_upgrade_3'], true);
        addBgm(later, 'camp');
        addBgm(later, 'map');
      }
      if (scene === 'reward') {
        if (run?.status === 'victory') addVoice(hot, run.classId ?? 'concurrency', ['victory_boss'], true);
        addVoice(hot, 'system', ['legendary_drop_1', 'legendary_drop_2']);
        addBgm(later, 'map');
      }
      if (scene === 'event') {
        addBgm(later, 'event');
        addBgm(later, 'map');
      }
      if (scene === 'map' && run) {
        const reachable = run.currentNodeId ? run.map.nodes.find(n => n.id === run.currentNodeId)?.nextIds : [run.map.startNodeId];
        let needBattleBgm = false, needCampVoices = false;
        const bossEncounterIds = new Set<string>();
        const playerHero = theme.heroClasses[run.classId ?? 'concurrency'];
        if (playerHero?.avatarPath) later.push(warmImage(playerHero.avatarPath));
        for (const node of run.map.nodes) {
          if (!reachable?.includes(node.id)) continue;
          if (node.encounterId) {
            const hero = theme.encounters[node.encounterId];
            const encDef = ENCOUNTERS_BY_ID[node.encounterId];
            // 下一可达遭遇的头像、全身立绘与入场语音全部提入 hot，保证点击进入节点即刻平滑播 VS 与开场人声。
            hot.push(warmImage(hero.avatarPath));
            if (hero.bodyArtPath) hot.push(warmImage(hero.bodyArtPath));
            addVoice(hot, node.encounterId, ['intro'], true);
            if (encDef?.tier === 'boss' || encDef?.hasPhaseTwo) {
              bossEncounterIds.add(node.encounterId);
              addVoice(later, node.encounterId, ['phase2', 'lowHp']);
            } else {
              needBattleBgm = true;
            }
          } else if (node.type === 'camp' || node.type === 'event') {
            hot.push(warmImage(node.type === 'camp' ? theme.scenes.campBg : theme.scenes.eventBg));
            if (node.type === 'camp') needCampVoices = true;
          }
        }
        for (const bossId of bossEncounterIds) {
          addBgm(hot, 'battle', 'boss', bossId);
          addBgm(later, 'battle', 'boss_phase2', bossId);
        }
        if (needBattleBgm) addBgm(hot, 'battle', 'normal');
        if (needCampVoices) addVoice(later, 'knight', ['camp_heal_1', 'camp_upgrade_1']);
        addCoreSfx(later);
      }
    }
    cancel = preloadAssets(hot, later, isBusy);
  };
  let disposed = false;
  refresh();
  if (voice && !voiceLine('knight', '1')) {
    void loadVoiceManifest().then(() => { if (!disposed) refresh(); });
  }
  document.addEventListener?.('visibilitychange', refresh);
  globalThis.window?.addEventListener?.('online', refresh);
  return () => {
    disposed = true;
    cancel?.();
    document.removeEventListener?.('visibilitychange', refresh);
    globalThis.window?.removeEventListener?.('online', refresh);
  };
}
