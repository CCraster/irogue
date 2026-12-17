# iRogue 角色与系统语音离线制作手册

本手册记录 v0.14.0 的 933 个触发点与 694 份独立录音。新增英雄、遭遇或系统提示前，先核对[世界观与角色声线档案](./LORE_AND_VOICE_BIBLE.md)里的立绘、身份和语气。**全部 20 组音色档案（`profiles.json`）与 21 份 24 kHz 原始干声母版（`.raw.wav`，共 3.16 MB）已入库保存在 `apps/irogue/voice-masters/`**（位于 `public/` 与 `src/` 之外，不进入 Vite 前端打包产物），配套的统一增量合成与质检脚本位于 `apps/irogue/scripts/voice-pipeline/`；仅大体积 TTS/ASR 模型权重由本机离线目录保存。

---

## 一、从角色干声到游戏录音

全套配音完全在本机 CPU 离线生产（零外部 API 费用、无数据外发），采用 **二段式声纹锁定管线**：

1. **阶段 1（音色立项与干声母版）**：
   - 先逐一打开对应角色的真实立绘（`public/assets/themes/backend-cyber/*.webp`），确认角色性别、体型、铠甲/机械材质和故事定位（参见 [LORE_AND_VOICE_BIBLE.md](./LORE_AND_VOICE_BIBLE.md)）。
   - 用 `Qwen3-TTS-12Hz-1.7B-VoiceDesign` 按自然语言人设描述生成该角色的 **1 条干净干声母版（`.raw.wav`，24 kHz，未加任何 EQ/回响/AAC 压缩）**；四位关底 Boss 可额外保留 1 条高燃转阶段干声母版。
   - 特例：一幕「死锁监牢」与锁链阵营沿用 `Qwen3-TTS-12Hz-1.7B-CustomVoice` 内置固定声线 `uncle_fu`，原生锁定声纹并支持 `instruct` 精细情绪控制。
2. **阶段 2（批量声纹克隆生产）**：
   - 用 `Qwen3-TTS-12Hz-1.7B-Base` 读取每个角色的干声母版，以 **`x_vector_only_mode=False`（ICL 模式）** 预计算并缓存 `create_voice_clone_prompt(ref_audio, ref_text)`。
   - 同一角色复用同一份声纹参考。先连听登场、重击和残血样本，确认音色与年龄感一致，再批量制作。
3. **阶段 3（统一后期、母带与全量质检）**：
   - 双向仅剪首尾静默（保留句中换气停顿）→ 按角色阵营施加极轻声学修饰 → 两轮实测 EBU R128 `-16 LUFS` 归一化与砖墙限幅 → 封装单声道 24 kHz 64 kbps AAC（`.m4a`，`+faststart`）。
   - 编码后对全部 `.m4a` 实测真峰值（必须 `<= -1.0 dBTP`）+ `sherpa-onnx-paraformer` INT8 自动转写初筛 + 时长/字速异常筛查 + 重点句与异常句人工亲耳复听。
4. **阶段 4（哈希去重导入与运行时集成）**：
   - 全部录音定稿后，一次性执行 `node scripts/import-voices.mjs <manifest.json>`，按内容 SHA-256 生成指纹文件名、自动合并共享录音、清理无引用旧文件，并生成随 JS 打包的 `src/renderer/voice-manifest.json`。

---

## 二、制作经验与常见问题

以下每一条均来自本次生产的真实踩坑验证，后续复用时请严格遵守：

### 1. 模型选型与声纹一致性避坑
- **禁止用 `0.6B-CustomVoice` 做情绪演绎**：Qwen 官方 `qwen3_tts_model.py` 在 `generate_custom_voice()` 中遇到 `0.6B` 会直接将 `instruct` 置空，导致情绪提示词完全失效。必须使用 `1.7B` 系列。
- **慎用 `CustomVoice` 内置预设声线**：实测内置男声/女声多数带明显口音或语种偏移（`Eric` 四川话、`Dylan` 北京轻浮腔、`aiden`/`ryan` 外语口音、`ono_anna`/`sohee` 日韩口音）；仅 `uncle_fu` 适合低沉沧桑老低音。其余角色一律用 `VoiceDesign` 定制标准普通话母版。
- **绝不能对同一角色的多句直接反复调 `VoiceDesign`**：`VoiceDesign` 每次调用都从文本分布重新采样虚拟演员，即便描述一字不差，连听 3 句就能听出音色与年龄感漂移；扩到几十句时会彻底串人。必须由 `1.7B-Base` 克隆锁定声纹。
- **克隆模式选 `ICL`（`x_vector_only_mode=False`），不选 `xvec`**：实测 `xvec` 语气发平且音色略飘；`ICL` 配合 2–3 秒清晰干声母版与精确 `ref_text`，在音色贴合度与情绪爆发力上全面胜出。
- **克隆源必须喂未处理干声 `.raw.wav`**：绝不要拿已经加过回响/通讯滤镜/AAC 有损压缩的 `.m4a` 当克隆参考音，否则后期再次叠加滤镜会产生闷糊和双重回声。

### 2. 选角与听感把关避坑
- **先看真实立绘，再定男女与体型声线**：绝不能只看角色中文名字脑补声线（本次初版仅看名字把「分区脑裂双魂」「链路猎手」「全表扫描巨兽」「冰霜雪崩重甲」配成了女声，核对 `.webp` 立绘后发现全是重甲机甲/男猎手，重录返工了 11 条）。
- **明确区分人物声线与系统播报声线**：15 个战斗角色以差异化男声/重甲声线立人设；机房中枢操作提示（`system`：算力不足、必须先攻击嘲讽目标等）使用独立冷静清澈的赛博女声 AI 播报员，玩家一听即分“角色在说话”还是“系统在提示”。
- **控制 `max_new_tokens` 上限与时长边界**：`12Hz` 语音编解码器约每秒 12 token，按 `min(140, max(44, len(spoken) * 4.5 + 24))` 动态限制可有效避免模型偶发尾音胡言乱语或超长静默；同时把耗时/字速异常（如 `>4.6s` 或 `>360ms/字`）纳入自动告警，专抓偶发咳嗽、口吃或截断。

### 3. 研发术语多音字与符号预处理规范（`text` 与 `ttsText` 严格分离）
UI 字幕、图鉴和 `voice-manifest.json` 的 `text` 永远保留游戏原文；仅在推理输入 `ttsText` 中做读音矫正。首批 582 份录音的复听记录可用于后续校音。

| 原文词 / 符号 | 常见误读 | `ttsText` 矫正写法 | 备注 |
| --- | --- | --- | --- |
| `联调`（反正是联调 / 联调环境） | `lián diào` | `连条` | 研发语境读 `lián tiáo` |
| `调风扇` | `diào fēng shàn` | `条风扇` | 调节风扇读 `tiáo`（`调度`/`调用` 保持原字读 `diào`） |
| `P0`（线上 P0 故障） | 吞音成“霹雳” | `线上 P 零 故障` | 字母与中文间留空格 |
| `QPS` / `DDL` | 连读含糊 | `Q P S` / `D D L` | 逐字母清晰读出 |
| `5%` / ` 1 点` | 英文或漏读 | `百分之五` / `一点` | 阿拉伯数字与百分号转中文口语 |
| `还在长`（膨胀体） | `hái zài cháng` | `还在涨` | 表示增长读 `zhǎng` |
| `漏锁一行` / `行锁` | `xíng` | `漏锁一航` / `航锁` | 数据行读 `háng`（`每一行`/`最后一行`/`百万行` 视实测核听） |
| `战场已满（5/5）` | 读出“五斜杠五” | `战场已满。` | 括号状态数字不念出 |
| `——` / `……` | 异常长停顿或杂音 | `，` | 统一换为逗号保持自然节奏 |

### 4. FFmpeg 后期与 AAC 母带实测避坑
- **切忌 `silenceremove=stop_periods=1`**：它会在句中逗号换气处直接停剪，把后半句全部裁没！必须用**双向仅剪开头**策略：
  `silenceremove=start_periods=1:start_duration=0.012:start_threshold=-50dB:start_silence=0.025,areverse,silenceremove=start_periods=1:start_duration=0.01:start_threshold=-50dB:start_silence=0.07,areverse,apad=pad_dur=0.03`
- **短句响度与 AAC 峰值上冲**：小于 3 秒的短句直接跑单轮 `loudnorm` 容易偏低到 `-22 LUFS`；先做两轮实测 `input_i` 增益补偿 + `alimiter` 压到 WAV，编码 64 kbps AAC 后**必须对最终 `.m4a` 复测 `input_tp`**。因为 AAC 心理声学编码会让部分尖锐辅音峰值上冲超过 `0 dBTP`（实测 `limit=0.78` 时约 10% 文件超标），超标文件须从 `.raw.wav` 用更严格限幅（`alimiter=limit=0.68` / `0.60`）重压，确保全库 `TP <= -1.0 dBTP`、`LUFS -17.7 ~ -15.8`。
- **单声道内存真相**：Web Audio 的 `decodeAudioData()` 会自动重采样到当前 `AudioContext` 采样率（通常 44.1 / 48 kHz），因此**降低源文件采样率省传输但不省解码后内存**，真正把解码 PCM 内存砍半的是**单声道（`-ac 1`）**。

### 5. 离线依赖安装与批量生产效率避坑
- **跳过 `gradio` 依赖死循环**：直接 `pip install qwen-tts` 会触发非推理依赖 `gradio` 长时间版本回溯；改用 `pip install --no-deps qwen-tts==0.1.1`，再单独安装 `transformers`、`accelerate`、`librosa`、`soundfile`、`onnxruntime`、`einops`（搭配已有 `torch`）。
- **权重下载与目录复用**：内网/代理限速时取消代理环境变量并用 8 路并发 Range 分片拉取；`0.6B`、`1.7B-CustomVoice`、`1.7B-VoiceDesign`、`1.7B-Base` 共用同一份 `speech_tokenizer/`，用软链接共享即可。
- **64 核 CPU 并行配比**：单进程设 `OMP_NUM_THREADS=12 OPENBLAS_NUM_THREADS=2 MKL_NUM_THREADS=12`，按角色分组开 4–5 路并发分片（使每个角色的 `voice_clone_prompt` 仅计算一次并常驻内存），每条平均摊销约 2.5–3 秒；`manifest` 打包时对 `sharedWith` 必须无条件覆盖目标文件（禁止只比对文件大小）。
- **Git 体积保护**：几百份 `.m4a` 仅在离线目录完成全量 ASR 筛查、峰值复修与人工听检定稿后再一次性导入并提交，避免反复覆盖二进制撑大仓库历史。

---

## 三、全库 20 组音色档案与声学后期配方

| Profile | 适用角色 / 场景 | 引擎与锁声方式 | 后期滤镜 (`postFx`) |
| --- | --- | --- | --- |
| `knight` | 首页地鼠骑士（18 句） | `1.7B-Base ICL` | `hero_clean`（80Hz 高通 + 3.2kHz +1.2dB 清晰度） |
| `hero_concurrency` / `hero_resilience` / `hero_ops` | 三大己方职业（各 33 句） | `1.7B-Base ICL` | `hero_comms`（110Hz–7.8kHz 轻战术通讯） |
| `system_ai` | 系统提示、开箱提示与无人设施 | `1.7B-Base ICL` | `hero_comms` |
| `ally_striker` | 轻装执行单位 | `1.7B-Base ICL` | `hero_clean` |
| `ally_bastion` | 重甲守卫 | `1.7B-Base ICL` | `hero_clean` |
| `ally_reaper` | 回收者 | `1.7B-Base ICL` | `enemy_cold` |
| `ally_vanguard` | 先锋及协同单位 | `1.7B-Base ICL` | `hero_clean` |
| `boss_deadlock` | 一幕关底 · 死锁监牢（32 句） | `1.7B-CustomVoice / uncle_fu` | `boss_cold`（160Hz +2.4dB + 26ms 极短冷反射） |
| `boss_partition` | 二幕关底 · 分区脑裂双魂（32 句） | `1.7B-Base ICL`（常态+高燃双母版） | `boss_twin`（22/46ms 单声道兼容轻镜像回响） |
| `boss_spike` | 三幕关底 · 十倍流量洪峰（31 句） | `1.7B-Base ICL`（常态+高燃双母版） | `boss_overdrive`（低频厚度 + 轻压缩冲击感） |
| `boss_abyss` | 四幕终局 · 混沌仲裁者（32 句） | `1.7B-Base ICL`（常态+高燃双母版） | `boss_abyss`（135Hz + 38/74ms 空旷冷回响） |
| `archetype_glitch` | 失控脚本 / 灰度脚本 / 竞态暗雷（50 句） | `1.7B-Base ICL` | `enemy_glitch`（135Hz–7.4kHz 冷干程序感） |
| `archetype_tentacles` | 泄漏 / 野协程 / 大 Key（51 句） | `1.7B-Base ICL` | `enemy_dark`（185Hz + 24ms 轻暗影回响） |
| `archetype_radar` | 全表扫描巨兽（39 句） | `1.7B-Base ICL` | `enemy_dark`（厚重青铜巨像男低音） |
| `archetype_frost` | 缓存雪崩 / 级联寒潮 / 上线风暴（58 句） | `1.7B-Base ICL` | `enemy_frost`（冷峭寒冰重甲） |
| `archetype_chains` | 死锁纠缠 / 锁表 / 通道阻塞（50 句） | `1.7B-CustomVoice / uncle_fu` | `enemy_cold`（克制冷硬前哨） |
| `archetype_twin` | 脑裂双主 / 主从延迟（41 句） | `1.7B-Base ICL` | `enemy_twin`（镜像前哨） |
| `archetype_flood` | 重试扩散潮（31 句） | `1.7B-Base ICL` | `enemy_overdrive`（风暴前锋） |

---

## 四、运行时声画同步与性能

1. **按需加载与缓存**。启动进度独立于语音加载。压缩字节按 URL 去重，最多 3 MiB。点播时复制一份传给 `decodeAudioData`，避免原缓存被转移。解码后的 PCM 按实际声道、采样帧数淘汰，最多 4 MiB 和 10 条。关闭语音、音量归零或全局静音立即停止请求与解码。
   - 实时点播和卡画、音效优先。当前场景最多两个并行预热任务，覆盖骑士高频句、三职业选角与首技、当前遭遇和手牌、常见拒绝、营地及传说掉落。
   - 空闲 1.5 秒后逐个预热牌库中的随从、英雄互动和口令，星图只看下一步可达的节点。操作、切页、切后台时让出带宽。省电画质、节省流量或 2G 时只预热当前手牌和遭遇。
2. **内容哈希**。`public/_headers` 为 `/audio/*` 设置一年强缓存。导入脚本将 SHA-256 前 12 位写入文件名，应用构建时把 `voice-manifest.json` 打包到脚本中。重录更换 URL，旧浏览器缓存自然失效。
3. **混音与避让**。语音走独立增益总线。播音期间配乐压低 4 dB，旧录音结束时只释放自己的节点。过场自然结束保留尾音，跳过过场、切后台或退出场景时淡出。
4. **各类语音的触发条件**
   - **关键事件与主动点击**在输入时立即出字。登场、首领二阶段、残血、首技、点按及互动的起播窗口为 550 毫秒，口令和首领回应为 450 毫秒。前奏单独计时。音频解锁、下载或解码超时后文字保持可见，旧录音过期。
   - **自动反应与闲聊**的起播窗口为 900 毫秒。技能与重击共用 8 秒冷却，闲聊与上一句结束至少间隔 12 秒。开启语音时，自动台词遇冷却或超时会一并跳过气泡。静音时保留文字互动。
   - **系统提示**直接显示文字。正常瞄准、松空、取消保持安静。拒绝播报从实际起播计时，相同原因间隔 3 秒，不同原因至少间隔 1 秒。
   - **拍牌与攻击**按 `card/<defId>`、`card_atk/<defId>` 接入，攻击取声明时的单位定义。43 张己方随从和 3 张敌方史诗都有登场录音。12 条攻击短呼按单位 UID 间隔 2.5 秒。连拍同类随从以 40 毫秒淡出换句，遇首领关键句和传说让位。传说每次打出都可播放，二阶段过场优先。职业传说指令按 `<heroId>/leg_*` 查找。
   - **口令与互动**战术口令间隔 8 秒，结束回合口令额外间隔 30 秒。主动互动间隔 3 秒。首领有 45% 概率在玩家台词自然结束约 500 毫秒后回应。新操作和离场取消未发生的回应。通关句在战报挂载后播放。

---

## 五、增加或重录语音的五个步骤

详细命令见 [scripts/voice-pipeline/README.md](../scripts/voice-pipeline/README.md)。

1. **核对文案与立绘**：确认新增台词所属角色 ID（或新建 profile）与真实立绘，按第 3 节登记到 [LORE_AND_VOICE_BIBLE.md](./LORE_AND_VOICE_BIBLE.md) 并编写增量条目 JSON；按 `voice-masters/profiles.json` 中的 `pronunciationOverrides` 检查多音字（UI 原文 `text` 保持不变）。
2. **复用入库干声母版**：老角色直接复用 `apps/irogue/voice-masters/` 中既有干声母版与 `profiles.json` 配置（含 SHA-256 校验，无需重定人设）；全新角色先用 `1.7B-VoiceDesign` 生成 2–3 秒清晰干声 `.raw.wav`、亲耳定稿后登记进 `voice-masters/profiles.json`。
3. **一键增量克隆与母带**：执行 `scripts/voice-pipeline/synthesize.py --entries <new.json> --out <dir> --merge-repo`（先跑 `--dry-run` 校验母版 SHA-256 与读音替换），自动走 `1.7B-Base` ICL 克隆 + 双向剪静音 + 角色 `postFx` + 两轮 `-16.2 LUFS` 限幅 + 编码后真峰值自适应复压（确保 `<= -1.05 dBTP`），并合并现有 933 条成品清单。
4. **自动初筛 + 人工复听**：执行 `scripts/voice-pipeline/audit.py --manifest <dir>/manifest.json` 跑响度、真峰值、字速与 Paraformer INT8 自动转写比对，对所有新增关键句及转写偏差句逐条亲耳复听，遇读错/口吃调 `ttsText` 或换 `seed` 重录。
5. **一键导入与回归**：在 `apps/irogue` 运行 `node scripts/import-voices.mjs <dir>/manifest.json`，执行 `npm run check && npm test && npm run build` 及多视口起播/静音零请求回归，确认后随代码一次提交。

## 六、交给导入脚本的文件

在制作目录中保存一份完整的 `manifest.json`。顶层 `entries` 为对象，下面展示其中一项的结构。交付时补齐所有旧条目与新增条目，导入成功后会清理目录里失去引用的哈希文件。

```json
{
  "entries": {
    "system:no_energy": {
      "id": "system",
      "cue": "no_energy",
      "text": "算力不足",
      "leadInMs": 0,
      "file": "system/no_energy.m4a",
      "durationMs": 1010,
      "sha256": "c1675f1b0d9780df03877c1c5f73d79a631d59cd1b1fa79dff8365f4ba09b8e4"
    }
  }
}
```

- `file` 必须是相对清单的 `<id>/<cue>.m4a`，容器头包含 `ftyp`。`id` 以小写字母开头，后接小写字母、数字或下划线。新 `cue` 用小写字母、数字或下划线，旧事件 `lowHp` 和 `heavyHit` 沿用现有拼写。
- 同一角色下 `text` 唯一。每个触发点写明整数 `leadInMs`，范围 0 至 1000 毫秒。提供正整数 `durationMs` 以便计算气泡停留时间。
- 推荐附上文件的完整 `sha256`。共享条目保留各自的制作路径，用 `sharedWith` 指向原录音的 `id:cue`，两个文件须逐字节相同。例如 `system:drag_target` 和 `system:pick_target` 的屏幕文字不同，仅在 Debug 试听时播放「请选择目标」。
- 扩展系统提示时更新 `src/renderer/Interaction.ts` 中的 `SYSTEM_PROMPTS` 以及对应操作分支。导入后核对 `src/renderer/voice-manifest.json`、`public/audio/voice/` 和 Debug 试听分组，按[回归手册](../qa/QA_PLAYBOOK.md)检查选目标、静音、冷却与中断。
