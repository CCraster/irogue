/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CARDS_BY_ID, COLLECTIBLE_CARD_IDS, ENEMY_CARD_IDS, TOKEN_CARD_IDS } from '../../engine/cards';
import { EVENTS } from '../../engine/events';
import { CAMPAIGNS } from '../../engine/campaigns';
import { ENCOUNTERS } from '../../engine/encounters';
import { RELICS } from '../../engine/relics';
import { DEFAULT_THEME_ID, THEMES, THEME_STORAGE_KEY, getThemePack, loadThemeId, saveThemeId } from '../registry';
import { LEARNING_STORAGE_KEY, getLearningSummary, loadLearningProgress, markKnowledgeSeen,
  saveLearningProgress, setKnowledgeStatus } from '../learningStore';
import type { KnowledgeStatus, LearningProgress } from '../learningStore';
import type { ThemeStorage } from '../storage';

class MemoryStorage implements ThemeStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => [key, ...allStrings(child)]);
  }
  return [];
}

/** 主题包含公开产品名与标准 Go 标识；网络地址、服务标识与凭据均无展示用途。 */
function containsSensitiveText(text: string): boolean {
  return [
    /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/,
    /\b(?:[a-f0-9]{1,4}:){7}[a-f0-9]{1,4}\b/i,
    /(?:\b[a-f0-9]{1,4})?::(?:[a-f0-9]{1,4}:)*[a-f0-9]{0,4}\b/i,
    /\b[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*\.[a-z][a-z0-9_-]*\b/,
    /BEGIN [A-Z ]*PRIVATE KEY|\bBearer\s+\S+|(?:api[_-]?key|secret|password|token)\s*[:=]\s*["']?\w+/i,
  ].some(pattern => pattern.test(text));
}

/** 只允许明确的通用事务语境，机器 ID 中的小写 tcc 也属于稳定玩法原型。 */
const ambiguousTransactionName = /(?<![a-z0-9_-])TCC(?![a-z0-9_-]|\s*(?:分布式事务|三段提交|三重奏))/i;
/** 类比直接连接工程直觉与战斗画面，工程约束在知识原理中说明。 */
const immersionBreakingAnalogy = /属于游戏设定|只是玩法类比|属于玩法表达|是游戏表达|仅作工程类比|不是实际并发保证|属于游戏类比|是玩法类比|只作玩法类比|属于玩法|属于游戏规则|(?:费用折扣|减费|击杀抽牌)是玩法奖励|(?:增益|护盾|算力奖励)是玩法|不是实际一致性保证|只是游戏表现/;

// glob 在磁盘上枚举真实文件；使用懒加载，只校验路径而不读取图片内容。
const publicAssets = import.meta.glob(['../../../public/assets/themes/**/*.webp'], { query: '?url' });

function expectAsset(path: string) {
  expect(path).toMatch(/^\/assets\/themes\/[a-z0-9-]+\/(?:(?:scenes|cards)\/)?[a-z0-9_-]+\.webp$/);
  expect(Object.hasOwn(publicAssets, `../../../public${path}`), path).toBe(true);
}

for (const [id, theme] of Object.entries(THEMES)) {
  describe(`theme integrity: ${id}`, () => {
    it('registers matching identity and nonempty presentation text without sensitive content', () => {
      expect(theme.id).toBe(id);
      for (const text of allStrings(theme)) {
        expect(text).not.toMatch(/[\p{Extended_Pictographic}\u2190-\u21ff\u2600-\u27bf\uFE0F]/u);
        expect(text.trim().length, text).toBeGreaterThan(0);
        expect(containsSensitiveText(text), text).toBe(false);
      }
    });
    it('covers exactly every collectible, enemy card and token, relic, and encounter', () => {
      expect(Object.keys(theme.cards).sort()).toEqual([...COLLECTIBLE_CARD_IDS, ...ENEMY_CARD_IDS, ...TOKEN_CARD_IDS].sort());
      expect(Object.keys(theme.relics).sort()).toEqual(RELICS.map(relic => relic.id).sort());
      expect(Object.keys(theme.encounters).sort()).toEqual(ENCOUNTERS.map(encounter => encounter.id).sort());
      for (const presentation of [...Object.values(theme.cards), ...Object.values(theme.relics), theme.hero, ...Object.values(theme.heroClasses)]) {
        expect(Object.hasOwn(theme.knowledgeEntries, presentation.knowledgeId), presentation.knowledgeId).toBe(true);
      }
      // 每张牌有可区分的图标，便于后续渲染层绘制定制图案。
      expect(new Set(Object.values(theme.cards).map(card => card.iconKey)).size).toBe(Object.keys(theme.cards).length);
    });
    it('resolves every hero and encounter image from public and every postbattle knowledge link', () => {
      expectAsset(theme.hero.avatarPath);
      for (const hero of Object.values(theme.heroClasses)) {
        expectAsset(hero.avatarPath); expect(theme.relics[hero.starterRelicId]).toBeDefined(); expect(hero.strategyDescription.length).toBeGreaterThan(10);
      }
      for (const path of Object.values(theme.scenes)) expectAsset(path);
      for (const encounter of Object.values(theme.encounters)) {
        expect(encounter.introQuote.trim()).not.toBe('');
        expect([...encounter.skillQuote].length).toBeGreaterThanOrEqual(6);
        expect([...encounter.skillQuote].length).toBeLessThanOrEqual(16);
        expectAsset(encounter.avatarPath);
        expect(encounter.avatarPath).toMatch(/\.webp$/);
        for (const text of [encounter.name, encounter.subtitle, encounter.stageLabel, encounter.heroPowerName,
          encounter.heroPowerDesc, encounter.heavyHitQuote, encounter.lowHpQuote, encounter.breakoutStyle]) expect(text?.trim()).toBeTruthy();
        expect(encounter.knowledgeId).toBe(encounter.postBattleQuiz.knowledgeId);
        const quiz = encounter.postBattleQuiz;
        expect(quiz.options).toHaveLength(3); expect(new Set(quiz.options.map(option => option.id)).size).toBe(3);
        expect(quiz.options.some(option => option.id === quiz.correctOptionId)).toBe(true);
        expect(theme.knowledgeEntries[quiz.knowledgeId]).toBeDefined();
        expect(quiz.question.length).toBeGreaterThan(10); expect(quiz.explanation.length).toBeGreaterThan(10);
        expect(encounter.postBattleInsight.keyPoints.length).toBeGreaterThanOrEqual(3);
        expect(Object.hasOwn(theme.knowledgeEntries, encounter.postBattleInsight.knowledgeId)).toBe(true);
      }
    });
    it('uses existing domains, stable knowledge IDs, full explanations and compact Go snippets', () => {
      const domainIds = theme.knowledgeDomains.map(domain => domain.id);
      expect(new Set(domainIds).size).toBe(domainIds.length);
      for (const [key, knowledge] of Object.entries(theme.knowledgeEntries)) {
        expect(knowledge.id).toBe(key);
        expect(key).toMatch(/^[a-z][a-z0-9_-]{0,127}$/);
        expect(domainIds).toContain(knowledge.domainId);
        expect(knowledge.goPracticeTip.trim()).not.toBe('');
        expect([...knowledge.oneLiner].length).toBeGreaterThanOrEqual(15);
        expect([...knowledge.oneLiner].length).toBeLessThanOrEqual(25);
        expect(knowledge.painPoint.length).toBeGreaterThan(10);
        expect(knowledge.workingPrinciple).toHaveLength(3);
        expect(knowledge.tradeoffsAndPitfalls.length).toBeGreaterThanOrEqual(2);
        expect(new Set(knowledge.relatedIds).size).toBeGreaterThanOrEqual(2);
        for (const related of knowledge.relatedIds) {
          expect(related).not.toBe(key); expect(theme.knowledgeEntries[related], related).toBeDefined();
        }
        expect(knowledge.codeSnippet?.trim()).toBeTruthy();
        expect(knowledge.plainExplanation.split('。').filter(Boolean).length).toBeGreaterThanOrEqual(2);
        if (knowledge.codeSnippet !== undefined) {
          expect(knowledge.codeSnippet.split('\n').length).toBeGreaterThanOrEqual(8);
          expect(knowledge.codeSnippet.split('\n').length).toBeLessThanOrEqual(15);
        }
      }
      for (const domain of domainIds) {
        expect(Object.values(theme.knowledgeEntries).some(knowledge => knowledge.domainId === domain)).toBe(true);
      }
    });
    it('defines the complete theme-neutral vocabulary and usable palette', () => {
      expect(Object.keys(theme.terminology.keywords).sort()).toEqual(
        ['taunt', 'shield', 'rush', 'onPlay', 'onDeath', 'freeze', 'overload'].sort());
      expect(Object.keys(theme.terminology.archetypeLabels).sort()).toEqual(['starter', 'swarm', 'defense', 'control', 'data'].sort());
      expect(Object.keys(theme.palette).sort()).toEqual([
        'boardBgTop', 'boardBgBottom', 'gridLine', 'laneGlow', 'playerAccent', 'enemyAccent', 'energyColor',
        'shieldColor', 'tauntColor', 'freezeColor', 'dangerColor', 'healColor', 'cardBg', 'cardBorder',
      ].sort());
      for (const color of Object.values(theme.palette)) {
        expect(color).toMatch(/^(?:#[\da-f]{6}|rgba\(\d+, \d+, \d+, (?:0(?:\.\d+)?|1)\))$/i);
      }
    });
  });
}

describe('backend-cyber content contract', () => {
  const theme = getThemePack('backend-cyber');
  it('provides the exact enemy names, effects, knowledge tags and independent art', () => {
    const expected = [
      ['enemy_zombie_coro_1_2_1', '僵尸协程', '协程泄漏', 'goroutine-leak', '突袭'],
      ['enemy_full_scan_2_1_4', '扫库巨像', '全表扫描', 'full-table-scan', '嘲讽'],
      ['enemy_penetration_wave_2', '穿透冲击', '缓存穿透', 'cache-penetration', '对目标打 2 · 抽 1'],
      ['enemy_retry_storm_3', '重试风暴', '重试风暴', 'retry-backoff', '召唤两个 1/1 脏请求包'],
      ['enemy_mem_leak_3_2_4', '泄漏软泥', '协程与内存泄漏', 'goroutine-leak', '宕机：招 1/1 脏请求包'],
      ['enemy_deadlock_chain_3', '死锁铁链', '死锁', 'deadlock', '打 1 并冻结目标'],
      ['enemy_timeout_flood_4', '超时洪流', '瞬时洪峰', 'traffic-spike', '敌方全场打 2'],
      ['enemy_lock_table_tx_4_2_6', '锁表长事务', '锁表长事务', 'long-tx-lock', '嘲讽 · 入场随机冻结'],
      ['enemy_split_pulse_5_4_5', '脑裂双魂', '分布式脑裂', 'split-brain', '护盾 · 入场全场打 1'],
    ];
    expect(expected.map(([id]) => id).sort()).toEqual([...ENEMY_CARD_IDS].sort());
    for (const [id, name, accentTag, knowledgeId, shortEffect] of expected) {
      expect(theme.cards[id]).toMatchObject({ name, accentTag, knowledgeId, shortEffect, artPath: `/assets/themes/backend-cyber/cards/${id}.webp` });
    }
  });
  it('supplies three class presentations and preserves the default hero entry', () => {
    expect(Object.keys(theme.heroClasses)).toEqual(['concurrency', 'resilience', 'ops']);
    expect(Object.values(theme.heroClasses).map(hero => hero.name)).toEqual(['并发调度流', '高可用容灾流', '精准运维流']);
    expect(Object.values(theme.heroClasses).map(hero => hero.heroPowerName)).toEqual(['go func()', '熔断护体', '链路探针']);
    for (const hero of Object.values(theme.heroClasses)) {
      expect(hero.tagline.trim()).toBeTruthy(); expect(hero.heroPowerDesc).toContain('2 算力');
      expect(theme.knowledgeEntries[hero.knowledgeId]).toBeDefined(); expectAsset(hero.avatarPath);
    }
    expect(theme.hero.heroPowerName).toBe(theme.heroClasses.concurrency.heroPowerName);
    expect(theme.hero.heroPowerDesc).toBe(theme.heroClasses.concurrency.heroPowerDesc);
    expect(theme.hero.name).toBe('架构师核心');
    expect(theme.heroClasses.resilience.heroPowerDesc).toContain('+0/+1');
    expect(theme.heroClasses.resilience.heroPowerDesc).toContain('改为恢复 2 点');
    expect(theme.relics.relic_class_resilience.rulesText.match(/1 点可用性护甲/g)).toHaveLength(2);
    expect(theme.relics.relic_class_ops.rulesText).toContain('首个运维指令结算后获得 1 点算力');
    expect(theme.relics.relic_extra_draw.rulesText).toContain('前两个回合');
    expect(theme.relics.relic_extra_draw.rulesText).toContain('牌库至少剩 3 张且手牌有空位');
    expect(theme.heroClasses.ops.heroPowerDesc).toContain('生命最低');
  });
  it('ships the complete V4 theme and six populated knowledge pillars', () => {
    expect(COLLECTIBLE_CARD_IDS).toHaveLength(76);
    expect(TOKEN_CARD_IDS).toHaveLength(6);
    expect(ENEMY_CARD_IDS).toHaveLength(9);
    expect(Object.keys(theme.cards)).toHaveLength(91);
    expect(Object.keys(theme.relics)).toHaveLength(36);
    expect(Object.keys(theme.encounters)).toHaveLength(22);
    expect(Object.keys(theme.events)).toHaveLength(20);
    expect(theme.knowledgeDomains.map(domain => domain.id)).toEqual([
      'gateway-boundary', 'cache-read', 'storage-query',
      'concurrency-consistency', 'architecture-governance', 'runtime-observability',
    ]);
    expect(Object.keys(theme.knowledgeEntries)).toHaveLength(146);
    expect(theme.confusedPairs).toHaveLength(12);
    expect(theme.name).toBe('赛博机房：核心决战');
    expect(theme.subtitle).toBe('构筑战术牌组 · 穿越十层主题战役');
    expect(theme.badgeText).toBe('服务端架构');
    expect(theme.terminology.mapNodeLabels).toEqual({
      battle: '压力战', elite: '精英压测', event: '架构决策', camp: '调优营地', market: '资源市场', lab: '架构实验室', boss: '终极洪峰',
    });
  });
  it('assigns every card a fixed rarity including starter and flagship exceptions', () => {
    const flagships = new Set(['unit_fsm_dispatcher_5_4_5', 'spell_tcc_combo_5', 'spell_reconcile_audit_4',
      'unit_gc_reaper_5_4_4', 'unit_fortress_bastion_5_3_7', 'spell_cryo_shatter_4']);
    const epics = new Set(['spell_canary_fanout_2', 'spell_circuit_counter_3', 'unit_script_runner_3_2_3']);
    for (const [id, card] of Object.entries(theme.cards)) {
      const def = CARDS_BY_ID[id];
      const expected = def.isToken || def.archetype === 'starter' ? 'common'
        : def.cost >= 6 || flagships.has(id) ? 'legendary' : def.cost >= 4 || epics.has(id) ? 'epic' : 'rare';
      expect(card.rarity, id).toBe(expected);
    }
  });
  it('links the ten new card presentations to their exact learning entries and effects', () => {
    const expected = [
      ['unit_replica_canary_3_2_4', '双生灰度卫', '护盾 · 入场回 2 可用性', 'replica-canary-publish'],
      ['unit_atomic_view_2_2_3', '镜像快显核', '连击：抽 1 张牌', 'in-memory-atomic-view'],
      ['unit_ledger_projector_4_3_5', '铸铁记账官', '入场抽 1 · 宕机回 3', 'immutable-ledger-cqrs'],
      ['unit_spi_hook_3_3_3', '外挂奇兵', '突袭 · 连击本回合 +1 算力', 'business-spi-extension'],
      ['unit_fsm_dispatcher_5_4_5', '状态机引擎', '入场：招2/2嘲讽并回2', 'unified-reward-fsm'],
      ['unit_dag_orchestrator_6_5_5', '星轨调度枢', '入场：敌方全场打 2 抽 1', 'delivery-dag-engine'],
      ['spell_two_phase_freeze_2', '资源冻结令', '伤害 2 并冻结 · 碎冰双倍 · 消灭抽 1', 'two-phase-freeze-settle'],
      ['spell_delayed_draw_ticket_3', '异步回执凭证', '抽 2 张牌 · 获得 1 算力', 'delayed-lottery-voucher'],
      ['spell_fatigue_exit_2', '滑动窗口退避', '令敌节点退场 · 回 3', 'frequency-cap-fatigue'],
      ['spell_reconcile_audit_4', '终局校准', '护甲 +4 · 全友方 +1/+1 和护盾', 'cross-system-reconciliation'],
    ];
    for (const [id, name, shortEffect, knowledgeId] of expected) {
      expect(theme.cards[id]).toMatchObject({ name, shortEffect, knowledgeId });
    }
    const v3RelicIds = ['relic_cdc_sync_heal', 'relic_ab_experiment_discount', 'relic_dynamic_pacing_atk', 'relic_bff_hydration_shield'];
    expect(v3RelicIds.map(id => [id, theme.relics[id].knowledgeId])).toEqual([
      ['relic_cdc_sync_heal', 'bc-db-isolation-cdc'], ['relic_ab_experiment_discount', 'ab-experiment-4c-4b'],
      ['relic_dynamic_pacing_atk', 'feedback-loop-pacing'], ['relic_bff_hydration_shield', 'bff-aggregation-hydration'],
    ]);
    expect(theme.events.event_replica_cutover.knowledgeId).toBe('replica-canary-publish');
    expect(theme.events.event_ledger_reconcile.knowledgeId).toBe('cross-system-reconciliation');
  });
  it('keeps every card and relic analogy focused on its engineering intuition', () => {
    for (const [id, presentation] of Object.entries({ ...theme.cards, ...theme.relics })) {
      expect(presentation.analogy, id).not.toMatch(immersionBreakingAnalogy);
    }
    for (const [id, entry] of Object.entries(theme.knowledgeEntries)) {
      expect(JSON.stringify(entry), id).not.toMatch(immersionBreakingAnalogy);
    }
  });
  it('anchors every card accent to a specific technical concept', () => {
    for (const [id, card] of Object.entries(theme.cards)) {
      expect(card.accentTag.trim(), id).not.toBe('');
      expect(['架构实践', '业务架构'], id).not.toContain(card.accentTag.trim());
    }
  });
  it('aligns the three revised units with their entry and death mechanics', () => {
    const ledger = CARDS_BY_ID.unit_ledger_projector_4_3_5;
    expect(ledger).toMatchObject({ cost: 4, attack: 3, health: 5, keywords: ['onPlay', 'onDeath'],
      onPlayEffects: [{ type: 'draw', amount: 1 }], onDeathEffects: [{ type: 'heal_hero', amount: 3 }] });
    const dispatcher = CARDS_BY_ID.unit_fsm_dispatcher_5_4_5;
    expect(dispatcher).toMatchObject({ cost: 5, attack: 4, health: 5, keywords: ['onPlay'], onPlayEffects: [
      { type: 'summon', defId: 'token_taunt_2_2', count: 1 }, { type: 'heal_hero', amount: 2 },
    ] });
    for (const def of [ledger, dispatcher]) expect(def.keywords).not.toContain('taunt');
    const index = CARDS_BY_ID.unit_draw_death_3_3_3;
    expect(index).toMatchObject({ cost: 3, attack: 3, health: 2, keywords: ['onPlay'], onPlayEffects: [{ type: 'draw', amount: 1 }, { type: 'combo_gain_energy', amount: 1 }] });
    expect(index.onDeathEffects).toBeUndefined();
    expect(theme.cards[index.id]).toMatchObject({ name: '覆盖索引', accentTag: '覆盖索引', shortEffect: '入场抽 1 · 连击算力 +1' });
  });
  it('distributes the former specialist entries across six generic engineering pillars', () => {
    expect(theme.knowledgeDomains).toHaveLength(6);
    const ids = ['replica-canary-publish', 'bc-db-isolation-cdc', 'immutable-ledger-cqrs', 'asset-ownership-boundary',
      'cross-system-reconciliation', 'business-spi-extension', 'in-memory-atomic-view', 'two-phase-freeze-settle',
      'unified-reward-fsm', 'read-path-side-effects', 'delayed-lottery-voucher', 'multi-stage-fission-instance',
      'delivery-dag-engine', 'recall-lazy-hydration', 'frequency-cap-fatigue', 'ab-experiment-4c-4b',
      'feedback-loop-pacing', 'bff-aggregation-hydration'];
    for (const id of ids) {
      const entry = theme.knowledgeEntries[id];
      expect(entry).toBeDefined();
      expect(entry.badge.trim()).toBeTruthy(); expect(entry.mechanicLink.trim()).toBeTruthy();
      expect(entry.codeSnippet?.trim()).toBeTruthy();
      expect(JSON.stringify(entry)).not.toMatch(/会员|营销|发奖|开奖|投放|资源位|不能不|不得不|并非不|不是不|没有不|不可不/);
    }
    expect(theme.confusedPairs.slice(-4).map(pair => pair.id)).toEqual([
      'primary-vs-replica', 'ledger-vs-projection', 'exp-4c-vs-4b', 'pure-read-vs-side-effect',
    ]);
  });
  it('references collectible and enemy card images, portraits, transparent cutouts, one emblem and scene images in WebP', () => {
    const paths = Object.keys(publicAssets);
    // 按主题引用统计卡图，76 张可收集卡 + 9 张敌方卡共 85 份独立卡图，同时校验 76 张可收集卡底层字节内容唯一（防仅改名拷贝）。
    expect(new Set(Object.values(theme.cards).map(card => card.artPath)).size).toBe(85);
    const collectibleArtPaths = COLLECTIBLE_CARD_IDS.map(id => theme.cards[id].artPath);
    expect(new Set(collectibleArtPaths).size).toBe(76);
    const cardArtBinaries = import.meta.glob<string>('../../../public/assets/themes/backend-cyber/cards/*.webp', {
      eager: true,
      query: '?inline',
      import: 'default',
    });
    const collectiblePayloads = collectibleArtPaths.map(artPath => {
      const key = `../../../public${artPath}`;
      const payload = cardArtBinaries[key];
      expect(payload, `missing binary payload for ${artPath}`).toBeTruthy();
      return payload;
    });
    expect(new Set(collectiblePayloads).size).toBe(76);
    expect(paths.filter(path => /backend-cyber\/(?:hero|boss)-/.test(path))).toHaveLength(24);
    expect(paths.filter(path => path.endsWith('/logo-emblem.webp'))).toHaveLength(1);
    expect(paths.filter(path => path.includes('/backend-cyber/scenes/'))).toHaveLength(7);
    for (const hero of Object.values(theme.heroClasses)) {
      expect(hero.bodyArtPath).toMatch(/^\/assets\/themes\/backend-cyber\/hero-[a-z0-9-]+-body\.webp$/);
      expectAsset(hero.bodyArtPath!);
    }
    for (const [id, enc] of Object.entries(theme.encounters)) {
      expect(enc.bodyArtPath, id).toMatch(/^\/assets\/themes\/backend-cyber\/boss-[a-z0-9-]+-body\.webp$/);
      expectAsset(enc.bodyArtPath!);
    }
    expectAsset(theme.scenes.rewardBg!);
    const legacy = import.meta.glob(['../../../public/assets/themes/backend-cyber/**/*.jpg', '../../../public/assets/themes/backend-cyber/**/*.png']);
    expect(Object.keys(legacy)).toEqual([]);
  });
  it('keeps every engine module independent of theme presentation', () => {
    const modules = import.meta.glob('../../engine/**/*.ts', { query: '?raw', import: 'default', eager: true });
    for (const [path, source] of Object.entries(modules)) {
      expect(source, path).not.toMatch(/(?:from\s*|import\s*\()["'][^"']*themes\//);
    }
  });
  it('provides concise card effects, exact art IDs and intentional token reuse', () => {
    const tokenArt: Record<string, string> = {
      token_shadow_1_1: 'unit_rush_1_1', token_rush_1_1: 'unit_rush_1_1', token_copy_2_2: 'unit_death_summon_4_3_3',
      token_taunt_2_2: 'unit_big_shield_7_5_7', token_boss_1_1: 'spell_dmg_draw_2_1',
      token_boss_3_2: 'spell_spawn_two_3',
    };
    for (const [id, card] of Object.entries(theme.cards)) {
      expect(card.shortEffect.trim().length, id).toBeGreaterThan(0);
      expect([...card.shortEffect].length, id).toBeLessThanOrEqual(26);
      expect(card.artPath).toMatch(/^\/assets\/themes\/backend-cyber\/cards\/[a-z0-9_]+\.webp$/);
      expect(card.artPath).toBe(`/assets/themes/backend-cyber/cards/${tokenArt[id] ?? id}.webp`);
      expectAsset(card.artPath);
    }
    expect(theme.cards.unit_aura_rush_5_3_5.shortEffect).toBe('嘲讽 · 光环友方 +1 攻');
    expect(theme.cards.spell_bounce_1.rulesText).toContain('拥有者');
    expect(theme.cards.spell_big_burst_6.rulesText).toContain('已冻结节点受到双倍伤害');
  });
  it('covers each event option ID and resolves event and comparison knowledge links', () => {
    expect(Object.keys(theme.events).sort()).toEqual(EVENTS.map(event => event.id).sort());
    for (const event of EVENTS) {
      const presentation = theme.events[event.id];
      expect(Object.keys(presentation.options).sort()).toEqual(event.options.map(option => option.id).sort());
      expect(theme.knowledgeEntries[presentation.knowledgeId]).toBeDefined();
      for (const option of Object.values(presentation.options)) {
        expect(option.label.trim()).not.toBe('');
        expect(option.effectSummary.trim()).not.toBe('');
        expect(option.insightHint.trim()).not.toBe('');
      }
    }
    expect(new Set(theme.confusedPairs.map(pair => pair.id)).size).toBe(12);
    expect(theme.confusedPairs.map(pair => pair.title)).toEqual([
      '穿透 / 击穿 / 雪崩', '高性能 / 高可用', '垂直拆分 / 水平拆分',
      '正向代理 / 反向代理', '四层负载均衡 / 七层负载均衡', 'RPC / Thrift',
      '主从复制 / 数据备份', '限流 / 熔断 / 降级',
      '在线正本 / 修改副本', '不可变账本 / 聚合读模型', '在线流量分组 / 管理预览读取', '纯读接口 / 查询期写副作用',
    ]);
    for (const pair of theme.confusedPairs) {
      expect(pair.items.length).toBeGreaterThanOrEqual(2);
      expect(pair.relatedKnowledgeIds.length).toBeGreaterThanOrEqual(2);
      for (const id of pair.relatedKnowledgeIds) expect(theme.knowledgeEntries[id], id).toBeDefined();
    }
  });
  it('keeps event rewards and removals aligned with the engine contract', () => {
    for (const event of EVENTS) for (const option of event.options) {
      const summary = theme.events[event.id].options[option.id].effectSummary;
      for (const effect of option.effects) {
        switch (effect.type) {
          case 'heal': expect(summary).toContain(`恢复 ${effect.amount}`); break;
          case 'lose_hp': expect(summary).toContain(`失去 ${effect.amount}`); break;
          case 'upgrade_random': expect(summary).toContain(`升级 ${effect.amount}`); break;
          case 'gain_relic': expect(summary).toContain('获得 1 个架构插件'); break;
          case 'add_card': expect(summary).toContain(`加入「${theme.cards[effect.defId].name}」`); break;
          case 'remove_card': expect(summary).toContain(`移除 1 张「${theme.cards[effect.defId].name}」`); break;
          case 'next_battle_modifier':
            if (effect.modifier.kind === 'strip_enemy_card') {
              const hint = theme.events[event.id].options[option.id].insightHint;
              expect(hint).toContain(`优先移除敌方 1 张「${theme.cards[effect.modifier.defId].name}」`);
              expect(hint).toContain('费用最高的牌，同费取洗牌前排在最前的一张');
            }
            break;
        }
      }
    }
  });
  it('describes reused seventh-layer battles with the correct cooldown and no fixed floor number', () => {
    for (const { encounterByLayer } of CAMPAIGNS) {
      const { l7Battle } = encounterByLayer;
      const { heroPowerCooldown } = ENCOUNTERS.find(e => e.id === l7Battle)!;
      const presentation = theme.encounters[l7Battle];
      expect(presentation.stageLabel).not.toContain('层');
      expect(presentation.heroPowerDesc).toContain(heroPowerCooldown === 1 ? '每个敌方回合' : `每 ${heroPowerCooldown} 个敌方回合`);
    }
  });
  it('provides phase dialogue for every encounter that has a second phase', () => {
    for (const encounter of ENCOUNTERS) {
      if (encounter.hasPhaseTwo) {
        expect(theme.encounters[encounter.id].phaseTwoTitle?.trim()).toBeTruthy();
        expect(theme.encounters[encounter.id].phaseTwoQuote?.trim()).toBeTruthy();
        expect(theme.encounters[encounter.id].phaseTwoDesc).toContain(String(encounter.phaseTwoHpThreshold));
      }
    }
    expect(theme.encounters.enc_elite_deadlock.heroPowerDesc).toContain('2 点伤害');
    expect(theme.encounters.enc_elite_split_brain.heroPowerDesc).toContain('恢复 2');
    expect(theme.knowledgeEntries.context.plainExplanation).toContain('主动监听');
    expect(theme.knowledgeEntries.waitgroup.plainExplanation).toContain('负责等待');
    expect(theme.knowledgeEntries.rds.plainExplanation).toContain('读请求');
    expect(theme.knowledgeEntries.gc.plainExplanation).toContain('并发');
  });
  it('contains zero ambiguous transaction abbreviations', () => {
    // 扫描序列化后的整个主题包，覆盖对象键、资源路径、Go 片段和全部文案。
    const serialized = JSON.stringify(theme);
    expect(serialized.match(ambiguousTransactionName)).toBeNull();
    expect(theme.knowledgeEntries['tcc-transaction'].plainExplanation).toContain('Try-Confirm-Cancel');
  });
  it('permits explicit public transaction terminology while catching ambiguous usage', () => {
    const transaction = ['T', 'CC'].join('');
    expect(ambiguousTransactionName.test(transaction + ' 动态配置')).toBe(true);
    expect(ambiguousTransactionName.test(transaction + ' 分布式事务')).toBe(false);
    expect(ambiguousTransactionName.test(transaction + ' 三段提交')).toBe(false);
    expect(ambiguousTransactionName.test(transaction + ' 三重奏')).toBe(false);
  });
});

describe('theme selection persistence', () => {
  let storage: MemoryStorage;
  beforeEach(() => { storage = new MemoryStorage(); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it('loads default, roundtrips registered selections and rejects invalid caller IDs', () => {
    expect(loadThemeId(storage)).toBe(DEFAULT_THEME_ID);
    for (const id of Object.keys(THEMES)) {
      expect(saveThemeId(id, storage)).toBe(true);
      expect(loadThemeId(storage)).toBe(id);
      expect(getThemePack(id)).toBe(THEMES[id]);
    }
    expect(getThemePack()).toBe(THEMES[DEFAULT_THEME_ID]);
    for (const id of ['unknown', '__proto__', 'constructor', 'toString']) {
      expect(getThemePack(id)).toBe(THEMES[DEFAULT_THEME_ID]);
      expect(() => saveThemeId(id, storage)).toThrow(TypeError);
    }
  });
  it.each(['{', 'null', '42', '[]', '{}', '"unknown"', '"__proto__"', 'backend-cyber'])('recovers bad theme selection: %s', raw => {
    storage.setItem(THEME_STORAGE_KEY, raw);
    expect(loadThemeId(storage)).toBe(DEFAULT_THEME_ID);
  });
  it('uses browser storage by default and handles denied reads and writes', () => {
    vi.stubGlobal('localStorage', storage);
    expect(saveThemeId(DEFAULT_THEME_ID)).toBe(true);
    expect(loadThemeId()).toBe(DEFAULT_THEME_ID);
    vi.stubGlobal('localStorage', undefined);
    expect(loadThemeId()).toBe(DEFAULT_THEME_ID);
    expect(saveThemeId(DEFAULT_THEME_ID)).toBe(false);
    const denied: ThemeStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
    expect(loadThemeId(denied)).toBe(DEFAULT_THEME_ID);
    expect(saveThemeId(DEFAULT_THEME_ID, denied)).toBe(false);
  });
});

describe('learning progress persistence boundary', () => {
  let storage: MemoryStorage;
  beforeEach(() => { storage = new MemoryStorage(); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it('roundtrips every status and returns independent snapshots', () => {
    expect(loadLearningProgress(storage)).toEqual({});
    const progress: LearningProgress = { first: 'unseen', second: 'seen', third: 'review', fourth: 'mastered' };
    expect(saveLearningProgress(progress, storage)).toBe(true);
    expect(loadLearningProgress(storage)).toEqual(progress);
    const loaded = loadLearningProgress(storage);
    loaded.first = 'mastered';
    expect(loadLearningProgress(storage).first).toBe('unseen');
  });
  it.each(['{', 'null', '[]', '42', 'true', '"seen"', '{"a":"unknown"}', '{"a":null}',
    '{"a":1}', '{"a":{}}', '{"a":[]}', '{"a":"SEEN"}', '{"valid":"seen","broken":false}',
    '{"__proto__":"seen"}', '{"constructor":"mastered"}', '{"prototype":"review"}',
    '{"":"seen"}', '{"with space":"seen"}'])('safely resets invalid JSON or schema: %s', raw => {
    storage.setItem(LEARNING_STORAGE_KEY, raw);
    expect(loadLearningProgress(storage)).toEqual({});
    expect({}).not.toHaveProperty('polluted');
  });
  it('accepts valid future-theme IDs and rejects keys beyond the ID contract', () => {
    storage.setItem(LEARNING_STORAGE_KEY, '{"future-theme-lesson":"review"}');
    expect(loadLearningProgress(storage)).toEqual({ 'future-theme-lesson': 'review' });
    storage.setItem(LEARNING_STORAGE_KEY, JSON.stringify({ ['a'.repeat(129)]: 'seen' }));
    expect(loadLearningProgress(storage)).toEqual({});
  });
  it('only upgrades unseen knowledge when discovering it and preserves manual choices', () => {
    saveLearningProgress({ first: 'unseen', second: 'seen', third: 'review', fourth: 'mastered' }, storage);
    expect(markKnowledgeSeen(['first', 'second', 'third', 'fourth', 'fifth', 'fifth'], storage)).toEqual({
      progress: { first: 'seen', second: 'seen', third: 'review', fourth: 'mastered', fifth: 'seen' }, persisted: true,
    });
    expect(markKnowledgeSeen([], storage).progress).toEqual(loadLearningProgress(storage));
  });
  it('persists every manual transition, including reset and review after mastery', () => {
    for (const status of ['seen', 'mastered', 'review', 'unseen'] as const) {
      expect(setKnowledgeStatus('lesson', status, storage)).toEqual({ progress: { lesson: status }, persisted: true });
      expect(loadLearningProgress(storage).lesson).toBe(status);
    }
  });
  it('counts only this theme, treating unseen and missing as undiscovered', () => {
    const theme = getThemePack();
    const ids = Object.keys(theme.knowledgeEntries);
    saveLearningProgress({ [ids[0]]: 'unseen', [ids[1]]: 'seen', [ids[2]]: 'review', [ids[3]]: 'mastered',
      'other-theme-lesson': 'mastered' }, storage);
    expect(getLearningSummary(theme, storage)).toEqual({ total: ids.length, discovered: 3, review: 1, mastered: 1 });
    expect(getLearningSummary({ ...theme, knowledgeEntries: {} }, storage)).toEqual(
      { total: 0, discovered: 0, review: 0, mastered: 0 });
  });
  it('surfaces invalid API input without overwriting a valid save', () => {
    saveLearningProgress({ first: 'mastered' }, storage);
    for (const id of ['__proto__', 'constructor', 'prototype', '', 'invalid.id']) {
      expect(() => markKnowledgeSeen(['valid', id], storage)).toThrow(TypeError);
      expect(() => setKnowledgeStatus(id, 'seen', storage)).toThrow(TypeError);
    }
    expect(() => setKnowledgeStatus('first', 'broken' as KnowledgeStatus, storage)).toThrow(TypeError);
    for (const bad of [null, [], { first: false }, new Date(), Object.create({ first: 'seen' }),
      Object.defineProperty({}, 'first', { get() { throw new Error('unexpected getter'); }, enumerable: true })]) {
      expect(() => saveLearningProgress(bad as LearningProgress, storage)).toThrow(TypeError);
    }
    expect(loadLearningProgress(storage)).toEqual({ first: 'mastered' });
  });
  it('uses browser storage automatically and recovers from malformed JSON before an update', () => {
    vi.stubGlobal('localStorage', storage);
    storage.setItem(LEARNING_STORAGE_KEY, '{');
    expect(markKnowledgeSeen(['go-goroutine']).persisted).toBe(true);
    expect(loadLearningProgress()).toEqual({ 'go-goroutine': 'seen' });
    expect(setKnowledgeStatus('go-goroutine', 'mastered').persisted).toBe(true);
    expect(getLearningSummary(getThemePack()).mastered).toBe(1);
  });
  it('reports unavailable storage and write failures with recoverable in-memory progress', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(loadLearningProgress()).toEqual({});
    expect(saveLearningProgress({ first: 'seen' })).toBe(false);
    expect(markKnowledgeSeen(['first'])).toEqual({ progress: { first: 'seen' }, persisted: false });
    const denied: ThemeStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); } };
    expect(loadLearningProgress(denied)).toEqual({});
    expect(saveLearningProgress({ first: 'seen' }, denied)).toBe(false);
    expect(setKnowledgeStatus('first', 'review', denied)).toEqual({ progress: { first: 'review' }, persisted: false });
    expect(getLearningSummary(getThemePack(), denied).discovered).toBe(0);
    storage.setItem(LEARNING_STORAGE_KEY, '{"first":"mastered"}');
    const readOnly: ThemeStorage = { getItem: key => storage.getItem(key), setItem() { throw new Error('quota'); } };
    expect(markKnowledgeSeen(['second'], readOnly)).toEqual({
      progress: { first: 'mastered', second: 'seen' }, persisted: false,
    });
    expect(loadLearningProgress(storage)).toEqual({ first: 'mastered' });
  });
  it('tolerates a throwing localStorage property accessor', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    try {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('blocked'); } });
      expect(loadLearningProgress()).toEqual({});
      expect(saveLearningProgress({})).toBe(false);
      expect(loadThemeId()).toBe(DEFAULT_THEME_ID);
      expect(saveThemeId(DEFAULT_THEME_ID)).toBe(false);
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });
});

describe('v0.5 campaign resources and practical knowledge', () => {
  const theme = getThemePack();
  const newIds = ['idl-compat', 'table-driven-test', 'go-layered-boundary', 'online-ddl-migration', 'long-tx-lock', 'golden-five-min-sop', 'shadow-load-test', 'pprof-flamegraph', 'postmortem-5why'];
  const practicalIds = ['race-condition', 'critical-section', 'concurrency-parallelism', 'api-gateway', 'service-discovery', 'rpc', 'cache-breakdown', 'cache-avalanche', 'big-key', 'composite-index', 'index-lookup', 'read-write-split', 'compensation', 'two-phase-commit', 'spof', 'metrics', 'deployment', 'failover'];
  const bound = new Set([
    ...Object.values(theme.cards).map(c => c.knowledgeId), ...Object.values(theme.relics).map(r => r.knowledgeId),
    ...Object.values(theme.events).flatMap(e => [e.knowledgeId, ...(e.knowledgeIds ?? [])]),
    ...Object.values(theme.encounters).flatMap(e => [e.postBattleInsight.knowledgeId, e.postBattleQuiz.knowledgeId, ...(e.knowledgeIds ?? [])]),
    ...Object.values(theme.heroClasses).map(h => h.knowledgeId),
  ]);
  it('assigns all 146 entries to a campaign and binds every requested practical entry', () => {
    expect(Object.keys(theme.knowledgeEntries)).toHaveLength(146);
    for (const id of [...newIds, ...practicalIds]) {
      const k = theme.knowledgeEntries[id]; expect(k, id).toBeDefined(); expect(bound.has(id), id).toBe(true);
      expect(k.painPoint.length).toBeGreaterThan(10); expect(k.workingPrinciple).toHaveLength(3);
      expect(k.tradeoffsAndPitfalls.length).toBeGreaterThanOrEqual(2); expect(k.relatedIds.length).toBeGreaterThanOrEqual(2);
      expect(k.codeSnippet!.split('\n').length).toBeGreaterThanOrEqual(8); expect(k.codeSnippet!.split('\n').length).toBeLessThanOrEqual(15);
    }
    expect(Object.keys(theme.knowledgeEntries).filter(id => !bound.has(id)).length).toBeLessThanOrEqual(30);
    for (const k of Object.values(theme.knowledgeEntries)) expect(theme.campaigns[k.campaignId!]).toBeDefined();
  });
  it('provides four complete presentations and six diagnostic desks with code and evidence', () => {
    expect(Object.keys(theme.campaigns)).toHaveLength(4);
    for (const c of Object.values(theme.campaigns)) { expect(c.learningGoals.length).toBeGreaterThanOrEqual(3); for (const value of [c.name, c.chapterTag, c.subtitle, c.description, c.themeColor, c.stageFocus, c.unlockHint]) expect(value.trim()).not.toBe(''); }
    const diagnostics = EVENTS.filter(e => e.kind === 'diagnostic'); expect(diagnostics).toHaveLength(6);
    for (const e of diagnostics) {
      const d = theme.events[e.id].diagnostic!; expect(d.signals.length).toBeGreaterThanOrEqual(3); expect(d.signals.length).toBeLessThanOrEqual(4);
      expect(d.optimalCodeSnippet.split('\n').length).toBeGreaterThanOrEqual(8); expect(d.optimalTip.length).toBeGreaterThan(10);
      expect(e.options.filter(o => o.isOptimalDiagnosis)).toHaveLength(1);
      for (const signal of d.signals) { expect(signal.metric).toBeTruthy(); expect(signal.value).toBeTruthy(); expect(['ok', 'warn', 'crit']).toContain(signal.level); }
    }
    for (const hero of Object.values(theme.heroClasses)) {
      expect(hero.tapQuips!.length).toBeGreaterThanOrEqual(8);
      expect(new Set(hero.tapQuips).size).toBe(hero.tapQuips!.length);
    }
    for (const e of Object.values(theme.encounters)) {
      expect(e.tapQuips!.length).toBeGreaterThanOrEqual(8);
      expect(new Set(e.tapQuips).size).toBe(e.tapQuips!.length);
    }
  });
});
