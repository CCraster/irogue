export type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
/** 旧键只读；解析成功后写入新键。配额不足仍返回已验证的内存值。 */
export function loadMigrated<T>(storage: StoragePort, key: string, legacyKey: string, parse: (value: unknown) => T | undefined): T | undefined {
  try {
    const current = storage.getItem(key);
    const raw = current ?? storage.getItem(legacyKey);
    if (raw === null) return undefined;
    const value = parse(JSON.parse(raw));
    if (value !== undefined && current === null) {
      try { storage.setItem(key, JSON.stringify(value)); } catch { /* 保留内存中的有效数据。 */ }
    }
    return value;
  } catch { return undefined; }
}
