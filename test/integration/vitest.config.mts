import { defineIntegrationVitestConfig } from '@rexezuge/tooling/vitest-integration';
import { KIT_NO_EXTERNAL } from '@rexezuge/tooling/vitest';
import { fileURLToPath } from 'node:url';

/**
 * Integration tests: the worker, the real DAOs, and a real database.
 *
 * `node:sqlite` stands in for D1 and the migrations are applied for real, so a foreign key or a PRAGMA that only holds in
 * production fails here rather than on the first deploy. Coverage is deliberately absent: these tests exercise behaviour
 * end to end, and the unit suite owns the coverage floor.
 */
export default defineIntegrationVitestConfig({
  scope: '@caldav-bridge',
  root: new URL('../../', import.meta.url).href,
  packages: ['shared', 'backend-runtime', 'backend-data', 'provider-clients', 'backend-services', 'contracts'],
  include: ['test/integration/**/*.test.ts'],
  // The kit stays inside Vite's pipeline so the `cloudflare:workers` alias below reaches it (Node cannot load that scheme).
  ssrNoExternal: [...KIT_NO_EXTERNAL, 'hono', 'chanfana'],
  aliases: [
    // `node:sqlite` stands in for D1 here, so there is no workerd runtime to provide `cloudflare:workers`.
    { find: 'cloudflare:workers', replacement: fileURLToPath(new URL('../mocks/cloudflare-workers.ts', import.meta.url)) },
    { find: '@caldav-bridge/background', replacement: fileURLToPath(new URL('../../apps/background/src', import.meta.url)) },
    { find: '@caldav-bridge/api', replacement: fileURLToPath(new URL('../../apps/api/src', import.meta.url)) },
    { find: /^@\//, replacement: `${fileURLToPath(new URL('../../apps/api/src', import.meta.url))}/` },
  ],
});
