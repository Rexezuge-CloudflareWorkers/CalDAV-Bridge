import { defineRepoVitestConfig } from '@rexezuge/tooling/vitest-repo';
import { fileURLToPath } from 'node:url';

/**
 * The unit suite, on the kit's single-file `projects` factory: a `node` backend project and a `happy-dom` SPA project
 * sharing one root coverage gate (the floor is the manifest's `quality.coverage`).
 *
 * `test/integration/` is a third suite with a config of its own; see `test/integration/vitest.config.mts`.
 */
export default defineRepoVitestConfig({
  scope: '@caldav-bridge',
  root: new URL('.', import.meta.url).href,
  packages: ['shared', 'backend-runtime', 'backend-data', 'provider-clients', 'backend-services', 'contracts'],
  mocks: ['workers'],

  backend: {
    include: ['test/**/*.test.ts'],
    exclude: ['**/node_modules/**', 'test/web/**', 'test/integration/**'],
    aliases: [
      { find: '@caldav-bridge/background', replacement: fileURLToPath(new URL('apps/background/src', import.meta.url)) },
      { find: '@caldav-bridge/api', replacement: fileURLToPath(new URL('apps/api/src', import.meta.url)) },
    ],
  },
  web: { environment: 'happy-dom', include: ['test/web/**/*.test.{ts,tsx}'], exclude: ['**/node_modules/**'] },

  coverageExclude: [
    // Presentational JSX whose behaviour is its rendering; the logic under it (`lib`, `hooks`, `services`) is measured.
    'apps/web/src/components/**',
    'apps/web/src/main.tsx',
    'apps/web/src/SpaApp.tsx',
    'packages/**/src/model/**',
  ],
});
