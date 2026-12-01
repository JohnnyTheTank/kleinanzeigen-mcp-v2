import { defineConfig } from 'vitest/config';

/** Checks the parsers against the real kleinanzeigen.de (npm run test:live). Not part of npm test. */
export default defineConfig({
  test: {
    include: ['test/live/**/*.live.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    // One file, run in order: each step uses the previous result and the requests stay few.
    fileParallelism: false,
  },
});
