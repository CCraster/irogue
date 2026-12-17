import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const sha256 = buf => createHash('sha256').update(buf).digest('hex');

it('完整校验后再替换清单，保留共享录音并仅清理失效的哈希文件', () => {
  // 在临时应用中执行真实导入器，防止测试改动仓库里的正式录音。
  const root = mkdtempSync(join(tmpdir(), 'irogue-import-'));
  try {
    for (const dir of ['scripts', 'src/renderer', 'knight', 'enemy']) mkdirSync(join(root, dir), { recursive: true });
    copyFileSync(new URL('./import-voices.mjs', import.meta.url), join(root, 'scripts/import-voices.mjs'));
    const first = { id: 'knight', cue: 'tease_4', text: '连点', leadInMs: 0, durationMs: 900, file: 'knight/tease_4.m4a' };
    const reaction = { ...first, id: 'enemy', cue: 'heavyHit', text: '受击', file: 'enemy/heavyHit.m4a' };
    const copy = { ...reaction, id: 'knight', cue: 'lowHp', file: 'knight/lowHp.m4a', sharedWith: 'enemy:heavyHit' };
    const run = (override = {}) => {
      writeFileSync(join(root, 'manifest.json'), JSON.stringify({ entries: [copy, first, { ...reaction, ...override }] }));
      return spawnSync(process.execPath, ['scripts/import-voices.mjs', 'manifest.json'], { cwd: root }).status;
    };
    const read = () => JSON.parse(readFileSync(join(root, 'src/renderer/voice-manifest.json'), 'utf8'));
    const record = (line, data) => writeFileSync(join(root, line.file), '0000ftyp' + data);
    record(first, '1');
    record(reaction, '2');
    record(copy, '2');
    expect(run()).toBe(0);
    const before = read();
    expect(before['knight/lowHp'].url).toBe(before['enemy/heavyHit'].url);
    const old = join(root, 'public', before['knight/tease_4'].url);
    const keep = join(root, 'public/audio/voice/knight/original.m4a');
    writeFileSync(keep, 'original');
    record(first, '3');
    for (const invalid of [{ leadInMs: 1001 }, { durationMs: 0 }, { cue: '../x' }, { cue: 'BadCue' }, { sha256: 'wrong' }]) {
      expect(run(invalid)).toBe(1);
    }
    writeFileSync(join(root, copy.file), 'bad');
    expect(run()).toBe(1);
    record(copy, '4');
    expect(run()).toBe(1);
    expect(read()).toEqual(before);
    expect(existsSync(old)).toBe(true);
    record(copy, '2');
    expect(run()).toBe(0);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(keep)).toBe(true);
    for (const { url } of Object.values(read())) expect(existsSync(join(root, 'public', url))).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('语音干声母版清单完整、21 份原始干声校验一致且 QA 脚本无硬编码私有路径', () => {
  const appRoot = new URL('..', import.meta.url).pathname;
  const mastersDir = join(appRoot, 'voice-masters');
  const cfg = JSON.parse(readFileSync(join(mastersDir, 'profiles.json'), 'utf8'));
  const profiles = Object.entries(cfg.profiles);
  expect(profiles).toHaveLength(20);

  let wavCount = 0;
  for (const [name, p] of profiles) {
    if (p.engine === 'custom_voice') {
      expect(p.qwenSpeaker, name).toBeTruthy();
      continue;
    }
    for (const [wavKey, shaKey, txtKey] of [['refWav', 'refSha256', 'refText'], ['intenseRefWav', 'intenseRefSha256', 'intenseRefText']]) {
      if (!p[wavKey]) continue;
      const full = join(mastersDir, p[wavKey]);
      expect(existsSync(full), `${name}.${wavKey}`).toBe(true);
      expect(sha256(readFileSync(full)), `${name}.${shaKey}`).toBe(p[shaKey]);
      expect(String(p[txtKey] || '').trim().length, `${name}.${txtKey}`).toBeGreaterThan(0);
      wavCount++;
    }
  }
  expect(wavCount).toBe(21);

  for (const rel of ['qa/capture-matrix.mjs', 'qa/cross-layer-audit.mjs', 'qa/ui-catalog.mjs', 'qa/ui-gallery-template.mjs', 'scripts/voice-pipeline/synthesize.py', 'scripts/voice-pipeline/audit.py']) {
    const src = readFileSync(join(appRoot, rel), 'utf8');
    expect(src, rel).not.toMatch(/\/Users\/[^/'"]+\/\.gemini|\/tmp\/irogue-opt/);
  }
});
