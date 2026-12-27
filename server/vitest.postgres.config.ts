import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/postgres/*.test.ts'],
    environment: 'node',
    testTimeout: 25000,
    hookTimeout: 25000,
    fileParallelism: false,
  },
});
