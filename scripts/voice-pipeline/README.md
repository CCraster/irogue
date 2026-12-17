# iRogue 增量语音合成与母带管线

本目录与 `apps/irogue/voice-masters/` 共同构成角色与系统语音的**可执行工程规范**：

- `apps/irogue/voice-masters/`：保存全部 **20 组音色档案**（`profiles.json`）及 **21 份 24 kHz 未处理干声母版（`.raw.wav`，共 3.16 MB，含 3 份关底 Boss 高燃二阶段母版与 SHA-256 校验摘要）**。目录位于 `public/` 与 `src/` 之外，Vite 生产构建不会打包进前端产物。
- `synthesize.py`：给已有角色增量新增或重录台词时，自动读取 `profiles.json` 中对应的原始干声母版、精确 `refText`、角色 `postFx` 滤镜与多音字读音词典，用 `Qwen3-TTS-12Hz-1.7B-Base`（ICL 模式）克隆锁声，完成双向剪静音、两轮 `-16.2 LUFS` 归一化与自适应 AAC 编码后真峰值限幅（确保 `TP <= -1.05 dBTP`）。
- `audit.py`：对输出目录中的 `.m4a` 批量校验 LUFS、编码后真峰值、字速与可选 Paraformer INT8 ASR 文本相似度。

## 给老角色增量加新台词（3 步）

1. 准备增量条目 JSON（例如 `/tmp/new-lines.json`）：

```json
[
  {
    "id": "knight",
    "cue": "tip_new",
    "text": "联调环境已就绪，随时可以开战！"
  }
]
```

> `profile` 可省略（默认按 `profiles.json` 的 `actorMap` 自动匹配）；需使用多音字矫正时会自动套用 `pronunciationOverrides`，也可显式传 `ttsText` 覆盖。关底 Boss 二阶段高燃台词传 `"intense": true` 即可自动切换高燃干声母版。

2. 先做零模型依赖校验，再执行增量合成并合并仓库现有成品：

```bash
# 仅校验 profile、母版 SHA-256 与读音替换
python3 scripts/voice-pipeline/synthesize.py --entries /tmp/new-lines.json --out /tmp/voice-out --dry-run

# 实际合成并合并现有 933 条成品清单
IROGUE_VOICE_MODELS_DIR=/path/to/voice-models \
IROGUE_FFMPEG=/path/to/ffmpeg \
  /path/to/voice-venv/bin/python scripts/voice-pipeline/synthesize.py \
    --entries /tmp/new-lines.json \
    --out /tmp/voice-out \
    --merge-repo
```

3. 运行自动质检并一键导入游戏仓库：

```bash
IROGUE_FFMPEG=/path/to/ffmpeg \
  python3 scripts/voice-pipeline/audit.py --manifest /tmp/voice-out/manifest.json

node scripts/import-voices.mjs /tmp/voice-out/manifest.json
```

完成后按 [VOICE_PRODUCTION_PLAYBOOK.md](../../docs/VOICE_PRODUCTION_PLAYBOOK.md) 与 [QA_PLAYBOOK.md](../../qa/QA_PLAYBOOK.md) 跑全套单测与人工复听确认。
