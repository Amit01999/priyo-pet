import { defineConfig } from 'vitest/config';

export default defineConfig({
  test:{
    include:['tests/round08/*.test.ts'],
    environment:'node',
    testTimeout:90000,
    hookTimeout:120000,
    fileParallelism:false,
  },
});
