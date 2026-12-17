/** 只依赖这两个方法，便于浏览器、无 DOM 环境与单元测试共用。 */
export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function getThemeStorage(): ThemeStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // 隐私设置可能让访问 localStorage 属性本身就抛出异常。
    return undefined;
  }
}
