import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { BaseDAO, EncryptedDAO, decryptSecret } from '@rexezuge/d1';
import { ConnectedApplicationDAO } from '@caldav-bridge/backend-data/dao';
import { asD1Queryable } from '../helpers/d1';
import { applyMigrations } from '../helpers/migrations';

// The kit's aes-gcm contract: base64 of exactly 32 bytes.
const MASTER_KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
const WRONG_KEY = 'AAAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';

/**
 * Ciphertext produced by this repo's code BEFORE the move to the kit's `EncryptedDAO`: `ConnectedApplicationDAO` sealed
 * `JSON.stringify(credentials)` with `encryptSecret(plaintext, masterKey)` from `@rexezuge/d1` 1.9.4 and stored the two
 * halves in `encrypted_credentials` / `credentials_iv`. Rows already in production look exactly like this, so the
 * converged DAO has to read them unchanged.
 */
const LEGACY_ENVELOPE = {
  ciphertext:
    '7CM8kq3X+oZBnYtUv9n7qmiuUuq7gKM/X/DFnikw4CLXKSL+5GPFUSKbDeDeg4Lt1XXNNrHYIjAiW5IDZRv+y1wmS8oTRb7HVUHMtvt0f5UvFWx+ZkdPFxZ/FurIywJWGUT7JrLtccn2NwObRCjEFBiW2n4b9HMSJxxlkE4c',
  iv: 'f/w+nH5bzsnWMHEm',
};
const LEGACY_CREDENTIALS = { clientId: 'fixture-client-id', clientSecret: 'fixture-client-secret', refreshToken: 'fixture-refresh-token' };

class SealedDAO extends EncryptedDAO {
  public constructor(database: ConstructorParameters<typeof EncryptedDAO>[0], key: string = MASTER_KEY) {
    super(database, key);
  }

  public sealValue(value: string) {
    return this.seal(value);
  }

  public openValue(envelope: { ciphertext: string; iv: string }) {
    return this.open(envelope);
  }
}

describe('EncryptedDAO (the kit base)', () => {
  it('reads ciphertext written by the previous code, unchanged', async () => {
    await expect(decryptSecret(LEGACY_ENVELOPE, MASTER_KEY)).resolves.toBe(JSON.stringify(LEGACY_CREDENTIALS));
    await expect(new SealedDAO(openDatabase()).openValue(LEGACY_ENVELOPE)).resolves.toBe(JSON.stringify(LEGACY_CREDENTIALS));
  });

  it('reads a legacy row through ConnectedApplicationDAO and the stored columns it always used', async () => {
    const database = new DatabaseSync(':memory:');
    database.exec('PRAGMA foreign_keys = ON');
    applyMigrations(database);
    database
      .prepare('INSERT INTO users (email, created_at, updated_at, id, current_email) VALUES (?, 1, 1, ?, ?)')
      .run('owner@example.test', 'user-1', 'owner@example.test');
    database
      .prepare(
        `INSERT INTO connected_applications
          (application_id, user_email, user_id, display_name, provider_id, connection_method,
           encrypted_credentials, credentials_iv, status, created_at, updated_at)
         VALUES ('app-1', 'owner@example.test', 'user-1', 'Legacy', 'google-calendar', 'oauth2', ?, ?, 'connected', 1, 1)`,
      )
      .run(LEGACY_ENVELOPE.ciphertext, LEGACY_ENVELOPE.iv);

    const application = await new ConnectedApplicationDAO(asD1Queryable(database), MASTER_KEY).getById('app-1');

    expect(application?.credentials).toEqual(LEGACY_CREDENTIALS);
  });

  it('fails closed on the wrong key instead of returning plaintext', async () => {
    await expect(new SealedDAO(openDatabase(), WRONG_KEY).openValue(LEGACY_ENVELOPE)).rejects.toThrow();
  });

  it('seals with a fresh IV per value and round-trips', async () => {
    const dao = new SealedDAO(openDatabase());
    const first = await dao.sealValue('client-secret-value');
    const second = await dao.sealValue('client-secret-value');

    expect(first.ciphertext).not.toContain('client-secret');
    expect(first.iv).not.toBe(second.iv);
    await expect(dao.openValue(first)).resolves.toBe('client-secret-value');
  });

  it('is a BaseDAO and refuses an empty key list', () => {
    expect(new SealedDAO(openDatabase())).toBeInstanceOf(BaseDAO);
    expect(() => new (class extends EncryptedDAO {})(openDatabase(), [])).toThrow();
  });
});

function openDatabase(): ReturnType<typeof asD1Queryable> {
  const database = new DatabaseSync(':memory:');
  applyMigrations(database);
  return asD1Queryable(database);
}
