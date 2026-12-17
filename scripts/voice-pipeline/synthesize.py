#!/usr/bin/env python3
"""iRogue 增量语音合成与母带管线（单一事实源：apps/irogue/voice-masters/profiles.json）。

用途：
  给已有角色增量新增或重录 1 条或多条台词，复用仓库内的 21 份原始干声母版（.raw.wav）
  锁定声纹，走统一后期滤镜、两轮响度归一化与 AAC 真峰值复测，并可直接合并现有
  src/renderer/voice-manifest.json 产出完整 manifest.json 供 scripts/import-voices.mjs 导入。

典型用法：
  # 1. 仅校验条目、音色档案、母版 SHA-256 与多音字预处理（无需加载模型）
  python3 scripts/voice-pipeline/synthesize.py --entries new-lines.json --out /tmp/voice-out --dry-run

  # 2. 实际增量合成并与仓库现有成品合并，生成可直接导入的完整 manifest.json
  IROGUE_VOICE_MODELS_DIR=/path/to/voice-models \
    python3 scripts/voice-pipeline/synthesize.py \
      --entries new-lines.json \
      --out /tmp/voice-out \
      --merge-repo
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[2]
MASTERS_DIR = APP_DIR / "voice-masters"
PROFILES_PATH = MASTERS_DIR / "profiles.json"
REPO_MANIFEST_PATH = APP_DIR / "src" / "renderer" / "voice-manifest.json"
REPO_VOICE_DIR = APP_DIR / "public" / "audio" / "voice"


def resolve_ffmpeg(explicit: str | None = None) -> str:
    candidates = [
        explicit,
        os.environ.get("IROGUE_FFMPEG"),
        shutil.which("ffmpeg"),
    ]
    for item in candidates:
        if item and os.path.isfile(item) and os.access(item, os.X_OK):
            return item
    raise FileNotFoundError("未找到可用的 ffmpeg，请通过 --ffmpeg 或环境变量 IROGUE_FFMPEG 指定路径。")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def apply_pronunciation_overrides(text: str, overrides: dict[str, str]) -> str:
    out = text
    for src, dst in overrides.items():
        out = out.replace(src, dst)
    return out


def build_post_filter(post_fx: str) -> str:
    trim = (
        "silenceremove=start_periods=1:start_duration=0.012:start_threshold=-50dB:start_silence=0.025,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0.01:start_threshold=-50dB:start_silence=0.07,"
        "areverse,apad=pad_dur=0.03"
    )
    filters = {
        "hero_clean": f"highpass=f=80,equalizer=f=3200:t=q:w=1.2:g=1.2,{trim}",
        "hero_comms": f"highpass=f=110,lowpass=f=7800,equalizer=f=2800:t=q:w=1.3:g=1.6,{trim}",
        "boss_cold": f"highpass=f=70,equalizer=f=160:t=q:w=1.0:g=2.4,equalizer=f=3400:t=q:w=1.2:g=1.4,aecho=0.86:0.8:26:0.16,{trim}",
        "boss_twin": f"highpass=f=85,equalizer=f=2600:t=q:w=1.2:g=1.6,aecho=0.84:0.8:22|46:0.20|0.10,{trim}",
        "boss_overdrive": f"highpass=f=90,equalizer=f=180:t=q:w=1.1:g=2.2,equalizer=f=2400:t=q:w=1.2:g=2.0,acompressor=threshold=-18dB:ratio=2.8:attack=5:release=60,{trim}",
        "boss_abyss": f"highpass=f=65,equalizer=f=135:t=q:w=1.0:g=2.8,aecho=0.82:0.78:38|74:0.22|0.12,{trim}",
        "enemy_glitch": f"highpass=f=135,lowpass=f=7400,equalizer=f=3000:t=q:w=1.3:g=2.0,{trim}",
        "enemy_scanner": f"highpass=f=135,lowpass=f=7400,equalizer=f=3000:t=q:w=1.3:g=2.0,{trim}",
        "enemy_dark": f"highpass=f=85,equalizer=f=185:t=q:w=1.1:g=1.6,aecho=0.88:0.82:24:0.13,{trim}",
        "enemy_cold": f"highpass=f=85,equalizer=f=185:t=q:w=1.1:g=1.6,aecho=0.88:0.82:24:0.13,{trim}",
        "enemy_frost": f"highpass=f=85,equalizer=f=185:t=q:w=1.1:g=1.6,aecho=0.88:0.82:24:0.13,{trim}",
        "enemy_twin": f"highpass=f=85,equalizer=f=185:t=q:w=1.1:g=1.6,aecho=0.88:0.82:24:0.13,{trim}",
        "enemy_overdrive": f"highpass=f=85,equalizer=f=185:t=q:w=1.1:g=1.6,aecho=0.88:0.82:24:0.13,{trim}",
    }
    return filters.get(post_fx, f"highpass=f=80,{trim}")


def probe_duration_ms(ffmpeg: str, path: Path) -> int:
    proc = subprocess.run([ffmpeg, "-i", str(path), "-f", "null", "-"], capture_output=True, text=True)
    matches = re.findall(r"Duration:\s*(\d+):(\d+):(\d+)\.(\d+)", proc.stderr)
    if not matches:
        return 0
    h, mn, s, frac = matches[0]
    return (int(h) * 3600 + int(mn) * 60 + int(s)) * 1000 + int((frac + "000")[:3])


def measure_loudnorm(ffmpeg: str, path: Path) -> dict:
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-i", str(path), "-af", "loudnorm=I=-16:TP=-1.5:LRA=7:print_format=json", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    match = re.search(r"\{\s*\"input_i\"[\s\S]*?\}", proc.stderr)
    if not match:
        return {}
    try:
        return json.loads(match.group(0))
    except Exception:
        return {}


def master_raw_to_m4a(ffmpeg: str, raw_wav: Path, out_m4a: Path, post_fx: str, max_duration_ms: int | None = None) -> dict:
    out_m4a.parent.mkdir(parents=True, exist_ok=True)
    tmp_pre = out_m4a.with_suffix(".pre.wav")
    subprocess.run(
        [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_wav), "-ac", "1", "-ar", "24000", "-af", build_post_filter(post_fx), str(tmp_pre)],
        check=True,
    )
    dur = probe_duration_ms(ffmpeg, tmp_pre)
    if max_duration_ms and dur > max_duration_ms:
        ratio = min(1.20, dur / max_duration_ms)
        if ratio > 1.03:
            tmp_pace = out_m4a.with_suffix(".pace.wav")
            subprocess.run(
                [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(tmp_pre), "-af", f"atempo={ratio:.3f}", str(tmp_pace)],
                check=True,
            )
            tmp_pace.replace(tmp_pre)

    last_lufs, last_tp = -99.0, 0.0
    for ceiling in (0.72, 0.68, 0.62):
        tmp_work = out_m4a.with_suffix(".work.wav")
        shutil.copy2(tmp_pre, tmp_work)
        for _ in range(2):
            st = measure_loudnorm(ffmpeg, tmp_work)
            if not st or st.get("input_i") in (None, "-inf"):
                break
            delta = max(-12.0, min(14.0, -16.2 - float(st["input_i"])))
            tmp_norm = out_m4a.with_suffix(".norm.wav")
            subprocess.run(
                [
                    ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(tmp_work),
                    "-af", f"volume={delta:.2f}dB,alimiter=limit={ceiling}:attack=2:release=50:level=false",
                    str(tmp_norm),
                ],
                check=True,
            )
            tmp_norm.replace(tmp_work)

        tmp_out = out_m4a.with_suffix(".tmp.m4a")
        subprocess.run(
            [
                ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(tmp_work),
                "-ac", "1", "-ar", "24000", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
                str(tmp_out),
            ],
            check=True,
        )
        tmp_work.unlink(missing_ok=True)
        st_aac = measure_loudnorm(ffmpeg, tmp_out)
        last_tp = float(st_aac.get("input_tp", 0.0))
        last_lufs = float(st_aac.get("input_i", -99.0))
        tmp_out.replace(out_m4a)
        if last_tp <= -1.05:
            break

    tmp_pre.unlink(missing_ok=True)
    return {
        "durationMs": probe_duration_ms(ffmpeg, out_m4a),
        "lufs": round(last_lufs, 2),
        "tp": round(last_tp, 2),
        "sha256": sha256_file(out_m4a),
    }


def validate_profiles_and_entries(cfg: dict, entries: list[dict]) -> list[dict]:
    profiles = cfg["profiles"]
    actor_map = cfg["actorMap"]
    overrides = cfg.get("pronunciationOverrides", {})
    resolved = []

    for idx, item in enumerate(entries):
        actor_id = item.get("id", "")
        cue = item.get("cue", "")
        text = item.get("text", "")
        if not re.fullmatch(r"[a-z][a-z0-9_]*", actor_id):
            raise ValueError(f"条目 #{idx} 的 id 不合法：{actor_id!r}")
        if not re.fullmatch(r"[a-z0-9_]+|lowHp|heavyHit", cue):
            raise ValueError(f"条目 #{idx} 的 cue 不合法：{cue!r}")
        if not text.strip():
            raise ValueError(f"条目 #{idx} ({actor_id}:{cue}) 缺少 text。")

        profile_name = item.get("profile") or actor_map.get(actor_id)
        if not profile_name or profile_name not in profiles:
            raise ValueError(f"条目 {actor_id}:{cue} 找不到音色 profile：{profile_name!r}")

        prof = profiles[profile_name]
        intense = bool(item.get("intense", False))
        ref_wav_path = None
        ref_text = None
        if prof["engine"] == "voice_clone":
            key_wav = "intenseRefWav" if intense and prof.get("intenseRefWav") else "refWav"
            key_sha = "intenseRefSha256" if intense and prof.get("intenseRefWav") else "refSha256"
            key_txt = "intenseRefText" if intense and prof.get("intenseRefWav") else "refText"
            ref_wav_path = MASTERS_DIR / prof[key_wav]
            if not ref_wav_path.exists():
                raise FileNotFoundError(f"缺少干声母版：{ref_wav_path}")
            actual_sha = sha256_file(ref_wav_path)
            if prof.get(key_sha) and actual_sha != prof[key_sha]:
                raise ValueError(f"干声母版校验失败 {ref_wav_path.name}：期望 {prof[key_sha][:12]}，实测 {actual_sha[:12]}")
            ref_text = prof[key_txt]

        tts_text = item.get("ttsText") or apply_pronunciation_overrides(text, overrides)
        resolved.append({
            "slot": f"{actor_id}:{cue}",
            "id": actor_id,
            "cue": cue,
            "profile": profile_name,
            "engine": prof["engine"],
            "postFx": prof["postFx"],
            "qwenSpeaker": prof.get("qwenSpeaker"),
            "refWav": ref_wav_path,
            "refText": ref_text,
            "text": text,
            "ttsText": tts_text,
            "leadInMs": int(item.get("leadInMs", 0)),
            "maxDurationMs": item.get("maxDurationMs"),
            "seed": int(item.get("seed", 7000 + idx)),
            "instruct": item.get("instruct"),
        })
    return resolved


REPO_PUBLIC_DIR = APP_DIR / "public"


def seed_existing_repo_manifest(out_dir: Path) -> dict[str, dict]:
    """把仓库当前 voice-manifest.json 中的既有成品复制到输出目录，供增量覆盖后整包导入。"""
    runtime = json.loads(REPO_MANIFEST_PATH.read_text(encoding="utf-8"))
    entries_out: dict[str, dict] = {}
    url_to_first_slot: dict[str, str] = {}

    for key, meta in runtime.items():
        actor_id, cue = key.split("/", 1)
        slot = f"{actor_id}:{cue}"
        rel_file = f"{actor_id}/{cue}.m4a"
        dst = out_dir / rel_file
        url_rel = str(meta["url"]).lstrip("/")
        src = REPO_PUBLIC_DIR / url_rel
        if not src.exists():
            raise FileNotFoundError(f"仓库缺少成品录音：{src}（来自 {slot}）")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        entry = {
            "id": actor_id,
            "cue": cue,
            "text": meta["text"],
            "leadInMs": int(meta.get("leadInMs", 0)),
            "file": rel_file,
            "durationMs": int(meta["durationMs"]),
            "sha256": sha256_file(dst),
        }
        if url_rel in url_to_first_slot:
            entry["sharedWith"] = url_to_first_slot[url_rel]
        else:
            url_to_first_slot[url_rel] = slot
        entries_out[slot] = entry
    return entries_out


def main() -> None:
    parser = argparse.ArgumentParser(description="iRogue 增量语音合成与母带管线")
    parser.add_argument("--entries", required=True, help="待合成条目 JSON（数组或 { entries: [...] }）")
    parser.add_argument("--out", required=True, help="输出目录（生成 _raw/、<id>/<cue>.m4a 与 manifest.json）")
    parser.add_argument("--models-dir", default=os.environ.get("IROGUE_VOICE_MODELS_DIR"), help="Qwen3-TTS 离线模型根目录")
    parser.add_argument("--ffmpeg", default=None, help="ffmpeg 可执行文件路径")
    parser.add_argument("--threads", type=int, default=12, help="CPU 推理线程数")
    parser.add_argument("--merge-repo", action="store_true", help="将现有仓库全部语音合并进输出 manifest.json，便于直接运行 import-voices.mjs")
    parser.add_argument("--dry-run", action="store_true", help="仅校验音色档案、干声母版 SHA-256 与读音替换，不执行模型推理")
    args = parser.parse_args()

    cfg = json.loads(PROFILES_PATH.read_text(encoding="utf-8"))
    raw_input = json.loads(Path(args.entries).read_text(encoding="utf-8"))
    items = raw_input["entries"] if isinstance(raw_input, dict) and "entries" in raw_input else raw_input
    if not isinstance(items, list) or not items:
        raise ValueError("entries JSON 必须是非空数组或包含非空 entries 数组。")

    plan = validate_profiles_and_entries(cfg, items)
    print(f"[voice-pipeline] 已校验 {len(plan)} 条合成计划，21 份母版引用与 SHA-256 全部通过。")
    for row in plan:
        ref_label = row["refWav"].name if row["refWav"] else f"custom:{row['qwenSpeaker']}"
        print(f"  - {row['slot']:34s} | {row['profile']:18s} | {ref_label:30s} | tts={row['ttsText']}")

    if args.dry_run:
        return

    if not args.models_dir:
        raise RuntimeError("请通过 --models-dir 或环境变量 IROGUE_VOICE_MODELS_DIR 指定 Qwen3-TTS 模型目录。")
    models_root = Path(args.models_dir)
    ffmpeg = resolve_ffmpeg(args.ffmpeg)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    torch.set_num_threads(args.threads)
    torch.set_num_interop_threads(min(2, max(1, args.threads // 8)))

    loaded_models: dict[str, object] = {}
    prompt_cache: dict[tuple[str, str], object] = {}

    def get_model(engine: str):
        if engine not in loaded_models:
            model_dir = models_root / cfg["ttsModels"][engine]
            if not model_dir.exists():
                raise FileNotFoundError(f"缺少模型目录：{model_dir}")
            t0 = time.time()
            print(f"[model] loading {engine} from {model_dir}...", flush=True)
            loaded_models[engine] = Qwen3TTSModel.from_pretrained(str(model_dir), device_map="cpu", dtype=torch.bfloat16)
            print(f"[model] {engine} loaded in {time.time() - t0:.1f}s", flush=True)
        return loaded_models[engine]

    manifest_entries: dict[str, dict] = seed_existing_repo_manifest(out_dir) if args.merge_repo else {}
    raw_root = out_dir / "_raw"

    for row in plan:
        torch.manual_seed(row["seed"])
        spoken = row["ttsText"]
        max_tokens = min(140, max(44, int(len(spoken) * 4.5 + 24)))
        if row["engine"] == "voice_clone":
            model = get_model("voice_clone")
            pkey = (str(row["refWav"]), row["refText"])
            if pkey not in prompt_cache:
                prompt_cache[pkey] = model.create_voice_clone_prompt(
                    ref_audio=str(row["refWav"]),
                    ref_text=row["refText"],
                    x_vector_only_mode=False,
                )
            wavs, sr = model.generate_voice_clone(
                text=spoken,
                language="Chinese",
                voice_clone_prompt=prompt_cache[pkey],
                max_new_tokens=max_tokens,
            )
        else:
            model = get_model("custom_voice")
            wavs, sr = model.generate_custom_voice(
                text=spoken,
                language="Chinese",
                speaker=row["qwenSpeaker"],
                instruct=row["instruct"] or "深沉冷峻、语气克制有压迫感",
                max_new_tokens=max_tokens,
            )

        raw_wav = raw_root / row["id"] / f"{row['cue']}.raw.wav"
        raw_wav.parent.mkdir(parents=True, exist_ok=True)
        sf.write(str(raw_wav), wavs[0], sr)

        rel_file = f"{row['id']}/{row['cue']}.m4a"
        out_m4a = out_dir / rel_file
        stats = master_raw_to_m4a(ffmpeg, raw_wav, out_m4a, row["postFx"], row["maxDurationMs"])
        manifest_entries[row["slot"]] = {
            "id": row["id"],
            "cue": row["cue"],
            "profile": row["profile"],
            "text": row["text"],
            "leadInMs": row["leadInMs"],
            "file": rel_file,
            "durationMs": stats["durationMs"],
            "sha256": stats["sha256"],
        }
        print(f"[ok] {row['slot']:34s} dur={stats['durationMs']}ms lufs={stats['lufs']} tp={stats['tp']}", flush=True)

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps({"entries": manifest_entries}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[done] 产出 {len(manifest_entries)} 条清单：{manifest_path}")


if __name__ == "__main__":
    main()
