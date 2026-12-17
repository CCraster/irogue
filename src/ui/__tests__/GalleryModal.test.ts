import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ENCOUNTERS, HERO_CLASS_IDS, getEffectiveCardDef } from '../../engine';
import { GALLERY_IDS } from '../../themes/collectionStore';
import { getThemePack } from '../../themes/gameRegistry';
import { archive } from '../../themes/backend-cyber/archive';
import { getThemePack as getCompleteTheme } from '../../themes/registry';
import { voiceCues } from '../../renderer/VoicePlayer';
import { advanceBootProgress } from '../BootSplash';
import { parseSettings } from '../settingsStore';
import GalleryModal, { auditionLines, filterCards, roleInfo } from '../GalleryModal';

const theme = getThemePack();
describe('独立收集图鉴和按需加载', () => {
  it('默认渲染 85 个卡位，已收集卡可选，其余展示剪影', () => {
    const html = renderToStaticMarkup(createElement(GalleryModal, {
      theme, collection: { cards: [GALLERY_IDS.cards[0]], relics: [], encounters: [] }, voice: false,
      onClose() {}, onKnowledge() {},
    }));
    expect(html.match(/data-card-id=/g)).toHaveLength(85);
    expect(html.match(/game-card silhouette/g)).toHaveLength(84);
    expect(html).toContain('aria-label="显示全部" aria-checked="false"');
  });
  it('阵营、费用、稀有度都能完整划分卡池，支持组合搜索', () => {
    const all = (ids: string[]) => expect(ids.sort()).toEqual([...GALLERY_IDS.cards].sort());
    all(['swarm', 'defense', 'control', 'neutral', 'enemy'].flatMap(group => filterCards(theme, '', group, '', '')));
    all(['common', 'rare', 'epic', 'legendary'].flatMap(rarity => filterCards(theme, '', '', '', rarity)));
    const costs = Array.from({ length: 6 }, (_, n) => filterCards(theme, '', '', String(n), ''));
    expect(costs.map(list => list.length)).toEqual([1, 8, 23, 23, 13, 17]); all(costs.flat());
    expect(filterCards(theme, ' gc ', '', '5', 'legendary')).toContain('unit_gc_reaper_5_4_4');
    for (const id of GALLERY_IDS.cards) expect(getEffectiveCardDef(id, true).id).toBe(id);
  });
  it('全套档案含人物设定、头像、立绘和每一条台词，传说法术三职业独立', () => {
    const roles = ['knight', ...HERO_CLASS_IDS, 'system', ...ENCOUNTERS.map(e => e.id)];
    expect(Object.keys(archive).sort()).toEqual([...roles].sort());
    const entries = roles.flatMap(id => {
      expect(roleInfo(theme, id).avatar).toBeTruthy();
      expect(roleInfo(theme, id).body).toBeTruthy();
      const lines = auditionLines(id, 'ops');
      expect(lines.map(l => l.cue)).toEqual(voiceCues(id)); return lines;
    });
    expect(entries).toHaveLength(875);
    const cards = GALLERY_IDS.cards.flatMap(id => auditionLines(id, 'ops'));
    expect(cards.filter(l => l.owner === 'card')).toHaveLength(46);
    expect(cards.filter(l => l.owner === 'card_atk')).toHaveLength(12);
    for (const role of HERO_CLASS_IDS)
      expect(GALLERY_IDS.cards.flatMap(id => auditionLines(id, role)).filter(l => l.owner === role)).toHaveLength(4);
  });
  it('轻量主题只含标题索引，146 条正文跟随详情分包', () => {
    const entries = Object.values(getCompleteTheme().knowledgeEntries);
    expect(entries).toHaveLength(146);
    for (const { id, title } of entries) expect(theme.knowledgeEntries[id]).toEqual({ id, title });
    const files = import.meta.glob<string>(['../../App.tsx','../../renderer/VoicePlayer.ts'], { query: '?raw', eager: true, import: 'default' });
    for (const name of ['GalleryModal', 'GuideModal', 'CardInspectModal', 'CodexModal'])
      expect(files['../../App.tsx']).toContain("import('./ui/" + name + "')");
    for (const name of ['SettingsModal', 'DeckViewerModal'])
      expect(files['../../App.tsx']).toContain("from './ui/" + name + "'");
    expect(files['../../App.tsx']).not.toContain('正在读取资料');
    expect(files['../../renderer/VoicePlayer.ts']).toContain("import('./voice-manifest.json')");
  });
  it('回访 400ms 仍需资源就绪，参谋设置兼容旧档', () => {
    expect(advanceBootProgress(99, 100, 399, 16, 400)).toBeLessThan(100);
    expect(advanceBootProgress(99, 85, 800, 16, 400)).toBeLessThan(100);
    expect(advanceBootProgress(99.8, 100, 404, 16, 400)).toBe(100);
    expect(advanceBootProgress(99.8, 100, 404, 16)).toBeLessThan(100);
    expect(parseSettings({}).tacticalAdvisorEnabled).toBe(true);
    expect(parseSettings({ tacticalAdvisorEnabled: 'false' }).tacticalAdvisorEnabled).toBe(true);
    expect(parseSettings({ tacticalAdvisorEnabled: false }).tacticalAdvisorEnabled).toBe(false);
  });
});
