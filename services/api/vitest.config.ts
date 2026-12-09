import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    pool: 'forks',
    // The e2e files share one running API and database, and each opens counters
    // for its run and restores the real hours afterwards. Run files one at a time
    // so one file's clean-up can't close a counter under another.
    fileParallelism: false,
  },
});
