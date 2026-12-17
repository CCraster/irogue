<div align="center">

<img src="public/assets/themes/backend-cyber/logo-emblem.webp" alt="iRogue Logo" width="110">

# iRogue · 赛博机房：核心决战

*把高并发、分布式存储与线上排障，变成一场节奏凌厉的暗金赛博肉鸽卡牌对决。*

[![Live Play](https://img.shields.io/badge/在线试玩-irogue.craster.top-38bdf8?style=for-the-badge)](https://irogue.craster.top/)
[![Stack](https://img.shields.io/badge/React%2019-PixiJS%208%20WebGL-20e47c?style=for-the-badge)](#技术架构)
[![Knowledge](https://img.shields.io/badge/后端架构知识-146%20词条%20%2B%20Go%20实战-f59e0b?style=for-the-badge)](#内容体量)
[![License](https://img.shields.io/badge/Code-MIT-3b82f6?style=for-the-badge)](LICENSE)

[**立即在线游玩**](https://irogue.craster.top/) · [**设计规范**](DESIGN_SPEC.md) · [**离线配音制作手册**](docs/VOICE_PRODUCTION_PLAYBOOK.md) · [**更多作品**](https://craster.top/games/)

<br>

<img src="docs/demo.gif" alt="iRogue 实机对战演示：PixiJS 8 赛博棋盘出牌召唤、敌方交锋与后端架构原理卡" width="760"><br>
<sub><b>实机对战演示</b> · PixiJS 8 赛博牌桌 → 悬停预览与拖牌召唤 → 回合交锋 → 一键查看 Go 后端架构原理卡</sub>

<br><br>

<img src="public/assets/themes/backend-cyber/scenes/board-desktop.webp" alt="iRogue 赛博机房棋盘预览" width="760">

</div>

---

## 项目亮点

- **玩牌即练架构**：每张卡牌、架构插件与 Boss 故障机制都映射真实的后端工程概念，战斗中随时查看**五段式原理卡片 + Go 实战代码片段**，战后微挑战与全卡/架构图鉴持续追踪掌握进度。
- **扎实肉鸽策略循环**：3 大流派职业、4 幕各 10 层策略分支星图、进阶压测难度 `L0 → L5`、开局换牌（Mulligan）、调优营地锻造 `+` 金卡/重构删牌，外加 4 关单回合**排障残局**练习。
- **本地 Web Worker 战术参谋**：己方回合在浏览器端纯本地推演合法行动序列，主动标出斩杀路线与首领转阶段风险。
- **全离线 20 组声线配音管线**：933 个语音触发点、694 份独立 `.m4a` 录音，全部由本机 `Qwen3-TTS-1.7B` 锁声纹离线生产并经 `Paraformer` ASR 质检；附完整 `voice-masters/` 干声母版与增量导入工具。
- **桌面 / 手机竖屏 / 紧凑横屏三端精调**：React 19 驱动交互与知识图鉴，PixiJS 8（WebGL）渲染立体棋盘、弧线指向箭头与高光顿帧，支持 iOS/Android 安装为全屏 PWA 与 JSON 存档导入导出。

---

## 视觉预览

### 三大架构流派

<table>
  <tr>
    <td align="center" width="33%">
      <img src="public/assets/themes/backend-cyber/hero-concurrency.webp" width="175" alt="高并发调度流"><br>
      <b>高并发调度流</b><br>
      <sub>Goroutine 并发协同、低费连招与算力弹性调度</sub>
    </td>
    <td align="center" width="33%">
      <img src="public/assets/themes/backend-cyber/hero-resilience.webp" width="175" alt="高可用容灾流"><br>
      <b>高可用容灾流</b><br>
      <sub>限流熔断、多活护盾与抗压反打体系</sub>
    </td>
    <td align="center" width="33%">
      <img src="public/assets/themes/backend-cyber/hero-ops.webp" width="175" alt="精准运维流"><br>
      <b>精准运维流</b><br>
      <sub>可观测探针、异常斩杀与精细牌库调度</sub>
    </td>
  </tr>
</table>

### 机房首领与场景

<table>
  <tr>
    <td align="center" width="25%">
      <img src="public/assets/themes/backend-cyber/boss-deadlock-v2.webp" width="150" alt="死锁监牢"><br>
      <b>死锁监牢</b><br>
      <sub>并发锁竞争危机</sub>
    </td>
    <td align="center" width="25%">
      <img src="public/assets/themes/backend-cyber/boss-cache-avalanche-v2.webp" width="150" alt="缓存雪崩"><br>
      <b>缓存雪崩</b><br>
      <sub>热点击穿与雪崩浪潮</sub>
    </td>
    <td align="center" width="25%">
      <img src="public/assets/themes/backend-cyber/boss-partition-v2.webp" width="150" alt="脑裂分区"><br>
      <b>脑裂分区</b><br>
      <sub>分布式一致性博弈</sub>
    </td>
    <td align="center" width="25%">
      <img src="public/assets/themes/backend-cyber/boss-abyss.webp" width="150" alt="混合深渊"><br>
      <b>混合深渊</b><br>
      <sub>终章全链路压测</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="public/assets/themes/backend-cyber/scenes/camp-bg.webp" width="360" alt="调优营地"><br>
      <sub>调优营地 · 热修复 / 锻造金卡 / 重构删牌</sub>
    </td>
    <td align="center" width="50%">
      <img src="public/assets/themes/backend-cyber/scenes/event-bg.webp" width="360" alt="告警诊断台"><br>
      <sub>告警诊断台 · 故障定位与实战代码复盘</sub>
    </td>
  </tr>
</table>

---

## 内容体量

| 维度 | 规模 |
| --- | --- |
| **可收集卡牌** | 76 张（含 `+` 金卡升级、4 档稀有度与专属立绘）+ 9 张 Boss 专属故障牌 |
| **架构插件（遗物）** | 27 件（含 3 件职业开局插件） |
| **随机事件与诊断台** | 20 个事件（含 6 处后端故障告警诊断台） |
| **后端架构知识库** | 6 大通用支柱 · 146 条深度知识词条 · 12 组最易混淆概念辨析 |
| **角色与系统配音** | 20 组声线 · 933 触发点 · 694 份独立 AAC 录音 + 21 份 24kHz 干声母版 |

---

## 快速开始

环境要求：**Node.js 20+**（推荐 Node.js 22）及支持 WebGL 的现代浏览器。

```bash
# 安装依赖
npm ci

# 本地开发预览
npm run dev

# 局域网真机试玩
npm run dev -- --host 0.0.0.0

# 类型检查与全量单测
npm run check
npm test

# 生产构建（输出至 dist/）
npm run build:pages
```

> 调试模式：在 URL 后追加 `?debug=1` 可开启懒加载的动效、音频、场景实验室与性能浮窗（与正式存档完全隔离）。

---

## 目录结构

```text
.
├── src/
│   ├── engine/         # 与展示完全解耦的 TypeScript 纯规则引擎、战役、残局与 Web Worker 参谋
│   ├── renderer/       # PixiJS 8 WebGL 立体棋盘、卡牌演出、语音播放器与 Web Audio 5 声部动态 BGM
│   ├── themes/         # 赛博机房主题包、146 条后端知识库、角色档案与图鉴存储
│   └── ui/             # React 19 出征、星图、图鉴、原理大窗、PWA 引导与离线存档导入导出
├── public/             # WebP 卡面/立绘/场景资源、694 份哈希去重语音与 PWA 清单
├── voice-masters/      # 21 份 24kHz 原始干声母版与 20 组音色档案
├── scripts/            # 离线配音合成/质检管线与 SHA-256 语音导入器
├── docs/               # 语音制作手册、世界观声线档案与美术风格基线
└── qa/                 # 六视口 DOM × Canvas 跨层审计与回归手册
```

---

## 许可证

- **源代码**：采用 [MIT License](LICENSE) 开源，欢迎自由学习、修改与二次开发。
- **原创素材**：本仓库中的原创卡牌立绘、场景美术、配乐、音效与语音资产版权归 **Craster** 所有；仅限随本项目体验与学习，商业复用或单独再分发需经作者授权。详见 [LICENSE](LICENSE)。
