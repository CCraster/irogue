import { describe, expect, it } from 'vitest';
import {
  LEGACY_REDIRECT_SECONDS,
  LEGACY_REDIRECT_TARGET,
  buildLegacyRedirectUrl,
  dismissLegacyNotice,
  isLegacyDomainHost,
  isLegacyNoticeDismissed,
  shouldPromptLegacyMigration,
} from '../legacyDomain';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
}

describe('legacyDomain', () => {
  it('仅在 pages.dev 旧域名或 preview-migrate=1 时提示，新域名与本地不触发', () => {
    const storage = createMemoryStorage();
    expect(LEGACY_REDIRECT_SECONDS).toBe(8);
    expect(isLegacyDomainHost('irogue.pages.dev')).toBe(true);
    expect(isLegacyDomainHost('preview-123.irogue.pages.dev')).toBe(true);
    expect(isLegacyDomainHost('irogue.craster.top')).toBe(false);
    expect(isLegacyDomainHost('localhost')).toBe(false);

    expect(shouldPromptLegacyMigration({ hostname: 'irogue.pages.dev', search: '' }, storage)).toBe(true);
    expect(shouldPromptLegacyMigration({ hostname: 'irogue.craster.top', search: '' }, storage)).toBe(false);
    expect(shouldPromptLegacyMigration({ hostname: 'localhost', search: '?preview-migrate=1' }, storage)).toBe(true);

    dismissLegacyNotice(storage);
    expect(isLegacyNoticeDismissed(storage)).toBe(true);
    expect(shouldPromptLegacyMigration({ hostname: 'irogue.pages.dev', search: '' }, storage)).toBe(false);
    expect(shouldPromptLegacyMigration({ hostname: 'localhost', search: '?preview-migrate=1' }, storage)).toBe(true);
  });

  it('保留路径、其他查询参数与锚点，并清理 preview-migrate 参数', () => {
    expect(buildLegacyRedirectUrl({ pathname: '/', search: '?debug=1&preview-migrate=1', hash: '#deck' }))
      .toBe(`${LEGACY_REDIRECT_TARGET}/?debug=1#deck`);
    expect(buildLegacyRedirectUrl({ pathname: '/ui', search: '?preview-migrate=1', hash: '' }))
      .toBe(`${LEGACY_REDIRECT_TARGET}/ui`);
    expect(buildLegacyRedirectUrl({ pathname: '/', search: '', hash: '' }))
      .toBe(`${LEGACY_REDIRECT_TARGET}/`);
  });
});
