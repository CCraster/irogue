// 离线制作目录中的音频只在导入时读取。运行时清单跟随 JS 构建，重录后按内容生成新 URL。
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const input = process.argv[2];
if (!input) throw new Error('请传入语音制作目录的 manifest.json 路径');
const { entries } = JSON.parse(readFileSync(input, 'utf8'));
if (!entries || typeof entries !== 'object' || !Object.keys(entries).length) throw new Error('语音清单为空');
const result = {};
const assets = new Map();
const texts = new Set();
// 两个战斗事件沿用既有驼峰拼写，其他台词用小写字母、数字和下划线命名。
const cuePattern = /^(?:[a-z0-9_]+|lowHp|heavyHit)$/;
// 不同战役可能共享同一段录音。优先使用原录音路径，两个触发点共用浏览器和解码缓存。
const ordered = Object.values(entries).sort((a, b) => Number(!!a.sharedWith) - Number(!!b.sharedWith));
for (const { id, cue, text, leadInMs, durationMs, file, sha256, sharedWith } of ordered) {
  const key = id + '/' + cue;
  if (typeof id !== 'string' || !/^[a-z][a-z0-9_]+$/.test(id) || typeof cue !== 'string' || !cuePattern.test(cue)
    || file !== key + '.m4a' || result[key] || typeof text !== 'string' || !text.trim()
    || (durationMs !== undefined && (!Number.isSafeInteger(durationMs) || durationMs <= 0))
    || !Number.isInteger(leadInMs) || leadInMs < 0 || leadInMs > 1000) throw new Error('语音条目异常 ' + key);
  const lookup = id + '\0' + text;
  if (texts.has(lookup)) throw new Error('同一角色的台词原文重复 ' + key);
  texts.add(lookup);
  const bytes = readFileSync(resolve(dirname(input), file));
  if (bytes.toString('ascii', 4, 8) !== 'ftyp') throw new Error('文件缺少 M4A 容器头 ' + key);
  const hash = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== undefined && sha256 !== hash) throw new Error('录音与清单摘要不符 ' + key);
  // 共享副本可能在重录后仍指向旧内容，即使字节数相同也要核对实际哈希。
  if (sharedWith !== undefined) {
    const original = typeof sharedWith === 'string' && result[sharedWith.replace(':', '/')];
    if (!original || original.url !== assets.get(hash)?.url) throw new Error('共享录音与原文件不一致 ' + key);
  }
  const url = assets.get(hash)?.url ?? '/audio/voice/' + key + '.' + hash.slice(0, 12) + '.m4a';
  if (!assets.has(hash)) assets.set(hash, { url, bytes });
  result[key] = { text, leadInMs, durationMs, url };
}
// 整份清单校验成功后再写文件，最后替换运行时清单。
for (const { url, bytes } of assets.values()) {
  const output = resolve(root, 'public' + url);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, bytes);
}
const manifest = resolve(root, 'src/renderer/voice-manifest.json');
writeFileSync(manifest + '.tmp', JSON.stringify(result, null, 2) + '\n');
renameSync(manifest + '.tmp', manifest);
// 清单替换成功后只删除由本脚本生成且已失效的哈希文件，保留其他文件和目录。
const live = new Set([...assets.values()].map(asset => asset.url));
const directory = resolve(root, 'public/audio/voice');
for (const role of readdirSync(directory, { withFileTypes: true })) {
  if (!role.isDirectory() || !/^[a-z][a-z0-9_]+$/.test(role.name)) continue;
  for (const file of readdirSync(resolve(directory, role.name), { withFileTypes: true })) {
    if (!file.isFile() || !/^[a-zA-Z0-9_]+\.[0-9a-f]{12}\.m4a$/.test(file.name)) continue;
    if (!live.has('/audio/voice/' + role.name + '/' + file.name)) unlinkSync(resolve(directory, role.name, file.name));
  }
}
console.log('已导入 ' + Object.keys(result).length + ' 条角色语音，共 ' + assets.size + ' 个音频文件');
