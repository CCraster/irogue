import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['./src/renderer/__tests__/loadVoices.ts'],
    // Vitest 默认把 CSS 替换为空字符串；守卫必须读取真实样式源码。
    css: { include: [/(?:styles|expedition|puzzles|gallery|advisor)\.css/] },
    include: ['src/**/__tests__/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
});
