/** 旧版 pages.dev 域名迁移至新主域名 irogue.craster.top 的判定与跳转地址构建。 */

export const LEGACY_REDIRECT_TARGET = 'https://irogue.craster.top';
export const LEGACY_REDIRECT_SECONDS = 8;
export const LEGACY_DISMISS_STORAGE_KEY = 'irogue.legacy-domain-dismissed.v1';

export interface LegacyLocationLike {
  hostname?: string;
  pathname?: string;
  search?: string;
  hash?: string;
}

export function isLegacyDomainHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return host === 'irogue.pages.dev' || host.endsWith('.pages.dev');
}

export function hasPreviewMigrateParam(search: string): boolean {
  if (!search) return false;
  try {
    return new URLSearchParams(search).get('preview-migrate') === '1';
  } catch {
    return false;
  }
}

export function isLegacyNoticeDismissed(
  storage: Pick<Storage, 'getItem'> | null = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
): boolean {
  try {
    return storage?.getItem(LEGACY_DISMISS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissLegacyNotice(
  storage: Pick<Storage, 'setItem'> | null = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
): void {
  try {
    storage?.setItem(LEGACY_DISMISS_STORAGE_KEY, '1');
  } catch {
    // 存储受限时忽略写入失败，仍允许关闭当前会话弹窗。
  }
}

export function shouldPromptLegacyMigration(
  locationLike: LegacyLocationLike | null = typeof window !== 'undefined' ? window.location : null,
  storage: Pick<Storage, 'getItem'> | null = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
): boolean {
  if (!locationLike) return false;
  if (hasPreviewMigrateParam(locationLike.search ?? '')) return true;
  if (!isLegacyDomainHost(locationLike.hostname ?? '')) return false;
  return !isLegacyNoticeDismissed(storage);
}

/** 构造迁移目标地址，保留路径、其他查询参数和锚点，并清理预览参数。 */
export function buildLegacyRedirectUrl(
  locationLike: LegacyLocationLike | null,
  targetOrigin: string = LEGACY_REDIRECT_TARGET,
): string {
  const pathname = locationLike?.pathname && locationLike.pathname.length > 0 ? locationLike.pathname : '/';
  const rawSearch = locationLike?.search ?? '';
  const hash = locationLike?.hash ?? '';
  let search = '';
  if (rawSearch) {
    try {
      const params = new URLSearchParams(rawSearch);
      params.delete('preview-migrate');
      const serialized = params.toString();
      if (serialized) search = `?${serialized}`;
    } catch {
      search = rawSearch;
    }
  }
  const cleanOrigin = targetOrigin.replace(/\/+$/, '');
  const normalizedPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${cleanOrigin}${normalizedPath}${search}${hash}`;
}
