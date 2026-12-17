import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const asset = name => readFileSync(new URL('../public/' + name, import.meta.url));
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

it('桌面启动优先全屏并允许横竖屏，安卓普通图标与自适应图标分别声明', () => {
  expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
  const manifest = JSON.parse(asset('manifest.webmanifest').toString());
  expect(manifest).toMatchObject({ display: 'fullscreen', orientation: 'any', start_url: '/', scope: '/' });
  expect(manifest.icons).toEqual(expect.arrayContaining([
    expect.objectContaining({ src: '/icon-192.png', purpose: 'any' }),
    expect.objectContaining({ src: '/icon-512.png', purpose: 'any' }),
    expect.objectContaining({ src: '/icon-maskable-512.png', purpose: 'maskable' }),
  ]));
  for (const icon of manifest.icons) {
    const png = asset(icon.src.slice(1));
    expect(png.toString('ascii', 1, 4)).toBe('PNG');
    expect(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20)).toBe(icon.sizes);
  }
});

it('快捷方式可从根目录读取多分辨率 ICO，网页提供高清 PNG 与苹果主屏幕入口', () => {
  const ico = asset('favicon.ico');
  expect(ico.readUInt32LE(0)).toBe(0x10000);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + i * 16;
    expect(ico[entry]).toBe(ico[entry + 1]);
    expect(ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8)).toBeLessThanOrEqual(ico.length);
    return ico[entry];
  });
  expect(sizes).toEqual([16, 32, 48, 64]);
  for (const file of ['favicon.ico', 'icon-192.png', 'apple-touch-icon.png']) expect(html).toContain('href="/' + file + '"');
  expect(html).toContain('viewport-fit=cover');
  expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
  expect(html).not.toContain('black-translucent');
});
