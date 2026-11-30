import { createSpaI18n } from '@rexezuge/web/i18n';

/**
 * The i18next runtime `LocalizedCurrentUserGate` reads its language from. The console's own copy is English only, so the
 * bundle is empty: the kit ships the gate's labels (loading, sign-in, retry) in every supported locale and the gate picks
 * the browser's language, with no key added here.
 */
export const spaI18n = createSpaI18n({
  supported: ['en'],
  fallback: 'en',
  resources: { en: {} },
  storageKey: 'caldav-bridge-lng',
});
