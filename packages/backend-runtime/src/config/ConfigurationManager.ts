import {
  DEFAULT_DB_CLEANUP_BATCH_SIZE,
  DEFAULT_DB_CLEANUP_CALDAV_CREDENTIAL_RETENTION_DAYS,
  DEFAULT_DB_CLEANUP_CALENDAR_TOMBSTONE_RETENTION_DAYS,
  DEFAULT_DB_CLEANUP_DRAFT_APPLICATION_RETENTION_DAYS,
  DEFAULT_DB_CLEANUP_EMPTY_USER_RETENTION_DAYS,
  DEFAULT_DB_CLEANUP_OAUTH2_SESSION_RETENTION_DAYS,
  DEFAULT_DEFAULT_CALDAV_CREDENTIAL_EXPIRY_DAYS,
  DEFAULT_MAX_APPLICATIONS_PER_USER,
  DEFAULT_MAX_CALDAV_CREDENTIALS_PER_APPLICATION,
  DEFAULT_MAX_CALDAV_CREDENTIAL_EXPIRY_DAYS,
  DEFAULT_OAUTH2_ACCESS_TOKEN_FALLBACK_TTL_SECONDS,
  DEFAULT_OAUTH2_ACCESS_TOKEN_MIN_VALID_SECONDS,
  DEFAULT_OAUTH2_STATE_EXPIRY_MINUTES,
} from '@caldav-bridge/shared/constants';
import { EnvParser } from '@rexezuge/runtime';

/**
 * The only deployment environments that may use the local `DEV_AUTH_EMAIL` bypass.
 */
const BYPASS_ENVIRONMENTS: ReadonlySet<string> = new Set(['development', 'dev', 'local', 'test']);

function trimmed(env: unknown, name: string): string | undefined {
  const value = (env as Record<string, unknown> | null | undefined)?.[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

class ConfigurationManager {
  // ─── Namespace groups ────────────────────────────────────────────────────────

  public static readonly oauth2 = {
    getStateExpiryMinutes: (env: unknown): number =>
      EnvParser.positiveInt(env, 'OAUTH2_STATE_EXPIRY_MINUTES', DEFAULT_OAUTH2_STATE_EXPIRY_MINUTES),
    getAccessTokenFallbackTtlSeconds: (env: unknown): number =>
      EnvParser.positiveInt(env, 'OAUTH2_ACCESS_TOKEN_FALLBACK_TTL_SECONDS', DEFAULT_OAUTH2_ACCESS_TOKEN_FALLBACK_TTL_SECONDS),
    /**
     * How much life must be left on a token for it to be worth caching.
     *
     * The cached TTL is shortened by this margin, so a token is refreshed
     * *before* it expires rather than after a request has already presented it.
     * It was declared as a variable in `wrangler.template.jsonc` and then
     * hardcoded as `Math.max(60, …)` at both call sites, so changing the deployed
     * configuration had no effect at all.
     */
    getAccessTokenMinValidSeconds: (env: unknown): number =>
      EnvParser.positiveInt(env, 'OAUTH2_ACCESS_TOKEN_MIN_VALID_SECONDS', DEFAULT_OAUTH2_ACCESS_TOKEN_MIN_VALID_SECONDS),
  };

  /**
   * Cloudflare Access and the local bypass. These vars are read structurally: `DEV_AUTH_EMAIL` and `ENVIRONMENT` are
   * deliberately absent from the wrangler template, so a deploy cannot enable the bypass by templating alone.
   */
  public static readonly auth = {
    getTeamDomain: (env: unknown): string | undefined => trimmed(env, 'TEAM_DOMAIN')?.replace(/\/$/, ''),
    getPolicyAud: (env: unknown): string | undefined => trimmed(env, 'POLICY_AUD'),
    getDevAuthEmail: (env: unknown): string | undefined => trimmed(env, 'DEV_AUTH_EMAIL'),
    /**
     * An allow-list on `ENVIRONMENT`: only a name that says "local" or "test" qualifies, and an unset variable is
     * production. A deny-list would open authentication for `staging` or a misspelled `prodcution`.
     */
    isBypassAllowed: (env: unknown): boolean => BYPASS_ENVIRONMENTS.has(trimmed(env, 'ENVIRONMENT')?.toLowerCase() ?? 'production'),
  };

  public static readonly limits = {
    getMaxApplicationsPerUser: (env: unknown): number =>
      EnvParser.positiveInt(env, 'MAX_APPLICATIONS_PER_USER', DEFAULT_MAX_APPLICATIONS_PER_USER),
  };

  public static readonly caldav = {
    getMaxCredentialsPerApplication: (env: unknown): number =>
      EnvParser.positiveInt(env, 'MAX_CALDAV_CREDENTIALS_PER_APPLICATION', DEFAULT_MAX_CALDAV_CREDENTIALS_PER_APPLICATION),
    getDefaultCredentialExpiryDays: (env: unknown): number =>
      EnvParser.positiveInt(env, 'DEFAULT_CALDAV_CREDENTIAL_EXPIRY_DAYS', DEFAULT_DEFAULT_CALDAV_CREDENTIAL_EXPIRY_DAYS),
    getMaxCredentialExpiryDays: (env: unknown): number =>
      EnvParser.positiveInt(env, 'MAX_CALDAV_CREDENTIAL_EXPIRY_DAYS', DEFAULT_MAX_CALDAV_CREDENTIAL_EXPIRY_DAYS),
  };

  public static readonly cleanup = {
    getBatchSize: (env: unknown): number => EnvParser.positiveInt(env, 'DB_CLEANUP_BATCH_SIZE', DEFAULT_DB_CLEANUP_BATCH_SIZE),
    getOAuth2SessionRetentionDays: (env: unknown): number =>
      EnvParser.nonNegativeInt(env, 'DB_CLEANUP_OAUTH2_SESSION_RETENTION_DAYS', DEFAULT_DB_CLEANUP_OAUTH2_SESSION_RETENTION_DAYS),
    getCalDavCredentialRetentionDays: (env: unknown): number =>
      EnvParser.nonNegativeInt(env, 'DB_CLEANUP_CALDAV_CREDENTIAL_RETENTION_DAYS', DEFAULT_DB_CLEANUP_CALDAV_CREDENTIAL_RETENTION_DAYS),
    getCalendarTombstoneRetentionDays: (env: unknown): number =>
      EnvParser.nonNegativeInt(env, 'DB_CLEANUP_CALENDAR_TOMBSTONE_RETENTION_DAYS', DEFAULT_DB_CLEANUP_CALENDAR_TOMBSTONE_RETENTION_DAYS),
    getDraftApplicationRetentionDays: (env: unknown): number =>
      EnvParser.nonNegativeInt(env, 'DB_CLEANUP_DRAFT_APPLICATION_RETENTION_DAYS', DEFAULT_DB_CLEANUP_DRAFT_APPLICATION_RETENTION_DAYS),
    getEmptyUserRetentionDays: (env: unknown): number =>
      EnvParser.nonNegativeInt(env, 'DB_CLEANUP_EMPTY_USER_RETENTION_DAYS', DEFAULT_DB_CLEANUP_EMPTY_USER_RETENTION_DAYS),
  };

  /**
   * Whether the API worker serves the built SPA itself.
   *
   * Not in a namespace group: it answers "should this route exist at all", which
   * is a question about the deployment rather than about one of the domains
   * above.
   */
  public static getServeSpaFromWorker(env: unknown): boolean {
    return EnvParser.boolean(env, 'SERVE_SPA_FROM_WORKER', 'false');
  }
}

export { ConfigurationManager };
