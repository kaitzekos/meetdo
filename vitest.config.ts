import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/src/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'apps/extension/test/**/*.test.js'],
    environment: 'node',
    env: { APP_SECRET: 'test-secret', DATA_DIR: path.join(os.tmpdir(), 'meetdo-test'), ANTHROPIC_API_KEY: '' },
  },
});
