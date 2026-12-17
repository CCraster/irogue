import { expect, it } from 'vitest';
import { version } from '../../../package.json';
import lock from '../../../package-lock.json';
import { APP_VERSION, BUILD_LABEL } from '../../version';

it('游戏版本和锁文件根包使用 package.json 中的三段版本号', () => {
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(lock.version).toBe(version);
  expect(lock.packages[''].version).toBe(version);
  expect(APP_VERSION).toBe(version);
  expect(BUILD_LABEL).toBe(`v${version}`);
});
