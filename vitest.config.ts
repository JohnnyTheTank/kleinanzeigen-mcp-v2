import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // The live check reaches kleinanzeigen.de; it runs with npm run test:live only.
    exclude: [...configDefaults.exclude, 'test/live/**'],
    environment: 'node',
    testTimeout: 15_000,
  },
});
