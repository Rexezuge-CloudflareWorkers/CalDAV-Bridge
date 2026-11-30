import { DatabaseSync } from 'node:sqlite';
import { CalDavCredentialUtil } from '@caldav-bridge/shared';
import { encryptSecret } from '@rexezuge/d1';
import { asD1Binding } from './d1';
import { applyMigrations } from './migrations';

/**
A 32-byte master key (base64), the shape the kit's AES-GCM contract requires.
*/
const MASTER_KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';

/**
 * The bindings a request through the worker needs: a real SQLite database with the migrations applied, behind a binding
 * that supports D1 sessions, plus the KV and secret bindings. `overrides` replace or add any of them (use
 * `ENVIRONMENT: 'test'` + `DEV_AUTH_EMAIL` for the local bypass, `TEAM_DOMAIN` + `POLICY_AUD` for real Access tokens).
 */
function testEnv(overrides: Record<string, unknown> = {}): { env: Env; database: DatabaseSync } {
  const database = new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys = ON');
  applyMigrations(database);
  const env = {
    DB: asD1Binding(database),
    AES_ENCRYPTION_KEY_SECRET: { get: async () => MASTER_KEY },
    OAUTH2_TOKEN_CACHE: { get: async () => null, put: async () => {} },
    ...overrides,
  } as unknown as Env;
  return { env, database };
}

/**
An execution context that runs `waitUntil` work to completion in the background.
*/
function testContext(): ExecutionContext {
  return { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
}

const DAV_APPLICATION_ID = '11111111-1111-4111-8111-111111111111';
const DAV_USERNAME = 'dav-user';
const DAV_PASSWORD = 'dav-password-s3cret';

/**
One connected application with one CalDAV app password, so a DAV request can authenticate.
*/
async function seedDavCredential(database: DatabaseSync): Promise<void> {
  const passwordHash = await CalDavCredentialUtil.hashPassword(DAV_PASSWORD);
  const sealed = await encryptSecret(
    JSON.stringify({ clientId: 'client-id', clientSecret: 'secret', refreshToken: 'refresh' }),
    MASTER_KEY,
  );
  database
    .prepare('INSERT INTO users (email, created_at, updated_at, id, current_email) VALUES (?, 1, 1, ?, ?)')
    .run('owner@example.com', 'user-1', 'owner@example.com');
  database
    .prepare('INSERT INTO user_emails (email, user_id, is_verified, created_at) VALUES (?, ?, 1, 1)')
    .run('owner@example.com', 'user-1');
  database
    .prepare(
      `INSERT INTO connected_applications
        (application_id, user_email, user_id, display_name, provider_id, connection_method,
         encrypted_credentials, credentials_iv, status, created_at, updated_at)
       VALUES (?, 'owner@example.com', 'user-1', 'App', 'google-calendar', 'oauth2', ?, ?, 'connected', 1, 1)`,
    )
    .run(DAV_APPLICATION_ID, sealed.ciphertext, sealed.iv);
  database
    .prepare(
      `INSERT INTO caldav_credentials
        (credential_id, application_id, username, password_hash, name, password_prefix, password_last_four, created_at, expires_at)
       VALUES ('credential-1', ?, ?, ?, 'Credential', 'dav', 'cret', 1, 4102444800)`,
    )
    .run(DAV_APPLICATION_ID, DAV_USERNAME, passwordHash);
}

function davBasic(): string {
  return `Basic ${btoa(`${DAV_USERNAME}:${DAV_PASSWORD}`)}`;
}

export { DAV_APPLICATION_ID, DAV_PASSWORD, DAV_USERNAME, MASTER_KEY, davBasic, seedDavCredential, testContext, testEnv };
