# 可插拔主题 V4

主题层负责卡面文案、场景路径、术语、Boss 台词与学习内容；引擎按稳定原型 ID 结算。

## 文件入口

- `types.ts`：主题中立的卡牌、事件、辨析与主题展示契约。
- `registry.ts`：主题注册与选择持久化；`index.ts` 提供公共导出。
- `learningStore.ts`、`storage.ts`：学习进度与可替换存储接口。
- `backend-cyber/cards.ts`：60 张可收集牌与 5 个衍生物，完整规则、短效果与图片路径。
- `backend-cyber/relics.ts`、`encounters.ts`：21 个遗物（含 3 个职业开局插件）、7 个遭遇与战后微挑战。
- `backend-cyber/events.ts`：8 个架构决策事件，选项 ID 与引擎一致。
- `backend-cyber/confusedPairs.ts`：12 组常见词义辨析。
- `backend-cyber/knowledge.ts`：6 大通用支柱、137 条词条，逐条提供痛点、机制、取舍、Go 片段与关联知识。
- `backend-cyber/index.ts`：主题元信息、色板、术语、地图节点名与场景路径。
- `__tests__/themeIntegrity.test.ts`：内容覆盖、资源、语义边界、去公司化与持久化测试。

## 内容与展示接入

读取 `getThemePack()` 后，按已校验的引擎卡牌 ID 查找 `theme.cards[id]`。`shortEffect` 供手牌效果盒直接显示，`rulesText` 用于完整规则；`analogy` 单独解释工程类比。短句遵循指定命名表，关键词允许仅 2 字，最长 26 字。衍生物明确复用指定卡图。所有卡牌都有必填的 `rarity`，起始牌与衍生物为 common，其余按费用和旗舰定位分为 rare、epic、legendary；稀有度与升级状态分别表达。

`theme.scenes` 提供首页、桌面棋盘、竖屏棋盘、事件、营地和徽记路径。`terminology.mapNodeLabels.camp` 为调优营地，营地的回复与升级逻辑由引擎提供。`introQuote`、`skillQuote` 和 `phaseTwoQuote` 提供气泡文案，展示方控制技能气泡持续 1.5 秒。当前主题交付提供展示数据，动画与卡面布局由消费方接入。

事件选项按引擎顺序展示，`effectSummary` 说明实际增删、升级与生命代价，`insightHint` 解释架构取舍。词条允许独立出现在图鉴，卡牌、事件、英雄、遗物、战后复盘和辨析均引用实际存在的知识 ID。

Go 示例为 8 至 15 行核心片段，标准库按标识导入，公开库使用各自包导入。示例中的仓储、执行器和协调器接口由接入方提供，并遵守片段声明的原子写入、版本条件与错误契约。每条知识提供一句话本质、故障痛点、三步机制、至少两条取舍和合法的关联词条。

## 学习状态与主题扩展

`markKnowledgeSeen` 自动把未发现词条设为 `seen`，保留 `review` 与 `mastered`。`setKnowledgeStatus` 支持主动调整；`getLearningSummary` 仅统计当前主题。合法 ID 由小写字母开头，包含数字、下划线或连字符，长度最多 128。读取存储时校验结构，写入失败保留可恢复的内存结果。

新增主题实现 `ThemePack` 并注册到 `THEMES`，覆盖全部玩法原型与事件；使用自己的资源、术语与知识库。接口保持题材中立，通用完整性测试遍历已注册主题。

## 验证

在项目目录执行：

```sh
npx vitest run src/engine/__tests__ src/themes/__tests__
npm run check
```

主题独立验证命令为 `npx vitest run --config src/themes/vitest.config.ts`。测试核对卡图路径，头像与场景图核对磁盘存在；全部卡图、头像、徽记与场景图统一使用 WebP，测试逐项校验磁盘资源。全主题序列化后扫描受限名称，通用事务缩写只允许明确的分布式事务语境。规则匹配使用大小写不敏感的名称边界，保证 `database` 等行业词可正常使用。

知识支柱统计：入口接入与边界保护 23、缓存体系与高并发读优化 13、数据存储与查询优化 23、并发控制、状态机与事务一致 34、服务架构、编排与动态治理 18、稳定性、可观测与 Go 运行时 26，共 137 条。
