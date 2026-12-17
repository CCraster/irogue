#!/usr/bin/env python3
"""iRogue 语音成品自动化质检脚本（响度、AAC 编码后真峰值、字速异常与可选 Paraformer ASR 校对）。

用法：
  python3 scripts/voice-pipeline/audit.py --manifest /tmp/voice-out/manifest.json
  IROGUE_PARAFORMER_DIR=/path/to/sherpa-onnx-paraformer \
    python3 scripts/voice-pipeline/audit.py --manifest /tmp/voice-out/manifest.json
"""
from __future__ import annotations

import argparse
import concurrent.futures
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path


def resolve_ffmpeg(explicit: str | None = None) -> str:
    for item in (explicit, os.environ.get("IROGUE_FFMPEG"), shutil.which("ffmpeg")):
        if item and os.path.isfile(item) and os.access(item, os.X_OK):
            return item
    raise FileNotFoundError("未找到可用的 ffmpeg，请通过 --ffmpeg 或环境变量 IROGUE_FFMPEG 指定路径。")


def norm(text: str) -> str:
    t = re.sub(r"[\s，。！？、,.?!·—…「」『』（）()\-]", "", text).lower()
    t = t.replace("百分之五", "5%").replace("一点", "1点").replace("p零", "p0")
    t = t.replace("连条", "联调").replace("联条", "联调").replace("条风扇", "调风扇")
    return t


def measure_lufs_and_duration(ffmpeg: str, path: Path) -> tuple[float, float, int]:
    proc = subprocess.run(
        [ffmpeg, "-hide_banner", "-i", str(path), "-af", "loudnorm=I=-16:TP=-1.5:LRA=7:print_format=json", "-f", "null", "-"],
        capture_output=True,
        text=True,
    )
    dur_m = re.findall(r"Duration:\s*(\d+):(\d+):(\d+)\.(\d+)", proc.stderr)
    dur_ms = 0
    if dur_m:
        h, mn, s, frac = dur_m[0]
        dur_ms = (int(h) * 3600 + int(mn) * 60 + int(s)) * 1000 + int((frac + "000")[:3])
    m = re.search(r"\{\s*\"input_i\"[\s\S]*?\}", proc.stderr)
    if not m:
        return (-99.0, 0.0, dur_ms)
    st = json.loads(m.group(0))
    return (float(st["input_i"]), float(st["input_tp"]), dur_ms)


def main() -> None:
    parser = argparse.ArgumentParser(description="iRogue 语音成品响度/真峰值/ASR 自动质检")
    parser.add_argument("--manifest", required=True, help="待检 manifest.json 路径")
    parser.add_argument("--ffmpeg", default=None, help="ffmpeg 可执行文件路径")
    parser.add_argument("--paraformer-dir", default=os.environ.get("IROGUE_PARAFORMER_DIR"), help="可选 Paraformer INT8 模型目录")
    parser.add_argument("--report", default=None, help="输出 JSON 报告路径（默认同目录 audit-report.json）")
    args = parser.parse_args()

    t0 = time.time()
    ffmpeg = resolve_ffmpeg(args.ffmpeg)
    manifest_path = Path(args.manifest)
    out_dir = manifest_path.parent
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    uniq = [(slot, e) for slot, e in manifest["entries"].items() if not e.get("sharedWith")]
    print(f"[audit] 开始检验 {len(uniq)} 份独立成品录音...", flush=True)

    def inspect_clip(item):
        slot, e = item
        p = out_dir / e["file"]
        lufs, tp, dur_ms = measure_lufs_and_duration(ffmpeg, p)
        return slot, e, p, lufs, tp, dur_ms

    measured = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for res in ex.map(inspect_clip, uniq):
            measured.append(res)

    recognizer = None
    np_mod = None
    if args.paraformer_dir and Path(args.paraformer_dir).is_dir():
        try:
            import numpy as np
            import sherpa_onnx as so

            pdir = Path(args.paraformer_dir)
            onnx = next(pdir.glob("*int8*.onnx"), next(pdir.glob("*.onnx")))
            recognizer = so.OfflineRecognizer.from_paraformer(
                paraformer=str(onnx),
                tokens=str(pdir / "tokens.txt"),
                num_threads=8,
            )
            np_mod = np
            print(f"[audit] 已启用 Paraformer ASR 校对：{onnx.name}", flush=True)
        except Exception as err:
            print(f"[audit] 跳过 ASR（{err}），继续执行响度与真峰值硬校验。", flush=True)

    results = []
    flagged = []
    for slot, e, path, lufs, tp, dur_ms in measured:
        asr = ""
        sim = 1.0
        exp_n = norm(e["text"])
        char_len = max(1, len(exp_n))
        ms_per_char = dur_ms / char_len
        if recognizer is not None and np_mod is not None:
            raw = subprocess.check_output([ffmpeg, "-loglevel", "error", "-i", str(path), "-ac", "1", "-ar", "16000", "-f", "f32le", "-"])
            pcm = np_mod.frombuffer(raw, dtype=np_mod.float32)
            stream = recognizer.create_stream()
            stream.accept_waveform(16000, np_mod.pad(pcm, (2800, 4500)))
            recognizer.decode_stream(stream)
            asr = stream.result.text.strip()
            sim = difflib.SequenceMatcher(None, exp_n, norm(asr)).ratio()

        reasons = []
        if recognizer is not None and sim < 0.72:
            reasons.append(f"low_sim={sim:.2f}")
        if dur_ms > 4600:
            reasons.append(f"too_long={dur_ms}ms")
        if dur_ms < 450:
            reasons.append(f"too_short={dur_ms}ms")
        if ms_per_char > 380 and dur_ms > 2400:
            reasons.append(f"slow_pace={ms_per_char:.0f}ms/ch")
        if not (-17.8 <= lufs <= -14.8):
            reasons.append(f"lufs={lufs:.2f}")
        if tp > -1.0:
            reasons.append(f"tp={tp:.2f}")

        row = {
            "slot": slot,
            "text": e["text"],
            "asr": asr,
            "sim": round(sim, 3),
            "durMs": dur_ms,
            "lufs": round(lufs, 2),
            "tp": round(tp, 2),
            "reasons": reasons,
        }
        results.append(row)
        if reasons:
            flagged.append(row)

    report_path = Path(args.report) if args.report else (out_dir / "audit-report.json")
    report_path.write_text(
        json.dumps({"total": len(results), "flaggedCount": len(flagged), "flagged": flagged, "all": results}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"[audit] 完成于 {time.time() - t0:.1f}s｜异常 {len(flagged)}/{len(results)}｜报告：{report_path}")
    for row in flagged[:30]:
        print(f"  - {row['slot']:34s} {','.join(row['reasons'])} | {row['text']} -> {row['asr']}")
    if any(r["tp"] > -1.0 for r in results):
        sys.exit(1)


if __name__ == "__main__":
    main()
