import { defineConfig } from 'vitest/config';

// 本配置支持仅运行主题完整性与持久化验收。
export default defineConfig({ test: { environment: 'node', include: ['src/themes/__tests__/**/*.test.ts'] } });
