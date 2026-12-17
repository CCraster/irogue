# iRogue 美术与音频资产风格指南（Asset Style Guide）

本指南固化 `apps/irogue` 的视觉、立绘、卡框、音乐、音效与语音资产基线。新增卡牌插画、角色头像、场景底图、音轨或台词前，必须按本文对齐风格参数与文件规范，确保新旧内容观感一致、包体受控。

---

## 一、全局视觉基线与双主题色系

视觉 Token 单一事实源位于 `src/themeTokens.ts`（同时驱动 PixiJS Canvas 与 CSS DOM）：

| 主题 ID | 名称 | 核心视觉基调 | 主辅配色 | 适用语境 |
| --- | --- | --- | --- | --- |
| `titanium-bronze`（默认） | 钛金青铜 | 冷峻机房暗底 + 精工拉丝钛金/暖青铜金属边框 + 翡翠/冰蓝算力点缀 | 深曜石底 `#080c15`、暖钛金 `#d8b272`、翡翠可操作光、洋红/猩红敌方警告 | 沉稳精致、高对比低疲劳的默认主力视觉 |
| `cyber-cyan` | 电光赛博 | 霓虹冷青光轨 + 暗夜蓝黑机房底座 + 紫青能量辉光 | 深蓝黑底、冷电青 `#38f2e6`、星辉紫 | 强赛博科技感替代皮肤 |

### 红线约束
- 禁止使用系统原生 Emoji 与 Unicode 图形箭头/几何符号（`visualSpecGuard.test.ts` 强制拦截）。
- 功能图标统一 2D 平面 `1.75px` 镂空描边 + 极小局部点睛，禁止大面积半透明实心块面与 3D 透视。
- 卡牌装饰语言（外框材质、稀有度宝石、冻结晶面棱角霜晶、贴边高稀有嘲讽盾顶、护盾六角能量膜）必须保持 Canvas（`CardSprite.ts`）与 DOM（`GameCard.tsx`、`styles.css`）同源一致。

---

## 二、2D 美术与 WebP 资产清单规范

运行期美术统一位于 `public/assets/themes/backend-cyber/`（共 **116 份 `.webp`**）：

| 资产类别 | 目录 / 命名约定 | 构图与风格要求 | 格式与体积预算 |
| --- | --- | --- | --- |
| **卡牌插画** | `cards/<card_id>.webp` | 暗色机房/架构隐喻主视觉，居中主体强轮廓，边缘自然压暗融入卡框，无任何文字/水印/边框；与 `src/themes/backend-cyber/cards.ts` 一一对应 | WebP，建议 `512×512` 或 `512×384`，单张 `25–65 KB` |
| **己方职业头像与全身立绘** | `hero-<class>.webp`、`hero-<class>-body.webp`（`concurrency` / `resilience` / `ops`） | 蓝青/钛金赛博战术装甲风；头像用于六边形英雄框（主体居中偏上便于破框探头）；全身立绘透明底或暗幕融边用于对峙转场 | WebP，头像 `512×512`，全身 `768×1024` 以内 |
| **敌方 / 关底 Boss 头像与全身立绘** | `boss-<slug>.webp` / `boss-<slug>-v2.webp`、`boss-<slug>-body.webp` | 猩红/洋红/深紫/冰蓝反派故障实体（机械锁链、双生分身、深海触手、冰霜重甲、扫描巨像等），强化机械质感与压迫感；新版 `v2` 头像强调面部/核心焦点的强识别度，缩小到 `54×54` 手机头像仍一眼可辨 | WebP，头像 `512×512`（`30–70 KB`），全身 `<= 160 KB` |
| **场景背景底图** | `scenes/<scene>.webp`（首页、星图、营地、事件、战场） | 低饱和暗色调建筑/机房纵深透视，中央留呼吸空间不抢前景 UI，上下边缘可与场景 `theme-color` 无缝羽化过渡 | WebP，宽屏 `16:9`，单张 `<= 180 KB` |
| **首页徽章与 PWA 图标** | `logo-emblem.webp`；`public/favicon*.png/svg`、`public/icon-*.png`、`public/apple-touch-icon.png` | 暗金六边盾徽与极简识别轮廓；PWA 与 Favicon 保留 PNG/SVG 兼容各端主屏幕 | PNG / SVG |

### 新增美术（头像 / 卡画）提示词与验收模板
新增立绘或卡画时，先对照同阵营既有 `.webp` 实拍图确认光影与质感，再遵循以下四条：
1. **光影与底色**：深邃暗底（深蓝黑 / 炭黑机房环境光），单一主色边光（己方钛金/冰青，敌方猩红/冰蓝/暗紫），避免白底或高饱和荧光粉。
2. **主体占比**：主体占画面 `65%–78%`，上下留出裁切余量；禁止画面内出现中英文字、数字或 UI 框。
3. **小尺寸可读性**：生成后必须缩至手机真实渲染尺寸（卡面约 `64×86`，头像约 `54×54`）肉眼复核剪影与核心亮点是否清晰。
4. **登记与预载**：转存 `.webp` 后同步登记到 `src/themes/backend-cyber/` 对应映射与 `src/ui/sceneAssets.ts`（如涉及首屏/场景预热），并跑 `themeIntegrity.test.ts` 验证无断链。

---

## 三、音乐（BGM）与打击音效（SFX）规范

非人声音频统一位于 `public/audio/`：

| 类型 | 文件列表 | 规格与混音标准 |
| --- | --- | --- |
| **场景 BGM（7 首）** | `home.m4a`、`map.m4a`、`camp.m4a`、`event.m4a`、`battle.m4a`、`boss.m4a`、`boss_phase2.m4a` | 单声道/立体声 AAC `.m4a`（`+faststart`），无缝循环点自然；由 `src/renderer/Sound.ts` 统一走独立增益总线并在人声播放期间自动压低 `4 dB`（Ducking）；弱网或解码失败时自动降级到 `Music.ts` 程序化 Web Audio 编曲 |
| **核心打击采样（6 份）** | `sfx_draw.m4a`、`sfx_play.m4a`、`sfx_heavy.m4a`、`sfx_lightning.m4a`、`sfx_shield_break.m4a`、`sfx_finisher.m4a` | 短促干脆、零直流偏移、起音无爆音；与 `Sound.ts` 程序化合成音效共用单声部预算与 `headroom` 限制（峰值 `< 0.92`，由 `sound.test.ts` 永久守卫） |

---

## 四、角色与系统语音规范（单一事实源）

语音是独立工程化管线，详见：
- 角色性格与世界观：[LORE_AND_VOICE_BIBLE.md](./LORE_AND_VOICE_BIBLE.md)
- 完整制作手册与踩坑记录：[VOICE_PRODUCTION_PLAYBOOK.md](./VOICE_PRODUCTION_PLAYBOOK.md)
- **原始干声母版资产**：`apps/irogue/voice-masters/`（20 组音色档案 `profiles.json` + 21 份 24 kHz `.raw.wav` 干声母版 + SHA-256 校验，由 `scripts/import-voices.test.mjs` 永久守卫）
- **增量合成与质检脚本**：`apps/irogue/scripts/voice-pipeline/`（`synthesize.py`、`audit.py`、`README.md`）
- **运行时导入器**：`apps/irogue/scripts/import-voices.mjs`（按内容 SHA-256 前 12 位生成强缓存文件名并写入 `src/renderer/voice-manifest.json`）

### 新增/重录语音不可违背的 4 条红线
1. 已有角色加新词必须克隆 `voice-masters/` 中的原始 `.raw.wav`（`1.7B-Base` ICL 模式），绝不拿成品 `.m4a` 二次克隆，也绝不直接重新调 `VoiceDesign`。
2. `text`（UI 字幕与图鉴原文）与 `ttsText`（研发术语多音字读音替换）严格分离。
3. 所有成品 `.m4a` 必须单声道 24 kHz 64 kbps AAC（`+faststart`），实测响度 `-17.8 ~ -14.8 LUFS`、编码后真峰值 `<= -1.0 dBTP`。
4. 全量通过 `audit.py` + 人工复听后，一次性执行 `node scripts/import-voices.mjs` 并提交。
