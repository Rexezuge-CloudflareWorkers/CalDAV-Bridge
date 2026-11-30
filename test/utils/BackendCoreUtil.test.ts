import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigurationManager } from '@caldav-bridge/backend-runtime/config';
import { decryptSecret, encryptSecret } from '@rexezuge/d1';
import { CryptoUtil, generateCodeVerifier, generateState, getCodeChallenge, getStateHash, TimestampUtil, UUIDUtil } from '@rexezuge/shared';
import { BaseUrlUtil } from '@caldav-bridge/shared';

describe('backend core utilities', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('derives base URLs from requests and trusted forwarding headers', () => {
    expect(BaseUrlUtil.getBaseUrl(new Request('http://worker.internal/user/me'))).toBe('http://worker.internal');
    expect(
      BaseUrlUtil.getBaseUrl(
        new Request('http://worker.internal/user/me', {
          headers: {
            'X-Forwarded-Proto': 'https',
            'X-Forwarded-Host': 'caldav.example.test',
          },
        }),
      ),
    ).toBe('https://caldav.example.test');
  });

  it('reads positive integer and SPA-serving configuration safely', () => {
    expect(ConfigurationManager.limits.getMaxApplicationsPerUser({ MAX_APPLICATIONS_PER_USER: '12' })).toBe(12);
    expect(ConfigurationManager.limits.getMaxApplicationsPerUser({ MAX_APPLICATIONS_PER_USER: '0' })).toBe(99);
    expect(ConfigurationManager.limits.getMaxApplicationsPerUser({ MAX_APPLICATIONS_PER_USER: '-1' })).toBe(99);
    expect(ConfigurationManager.limits.getMaxApplicationsPerUser({ MAX_APPLICATIONS_PER_USER: 'not-a-number' })).toBe(99);
    expect(ConfigurationManager.limits.getMaxApplicationsPerUser({})).toBe(99);
    expect(ConfigurationManager.getServeSpaFromWorker({ SERVE_SPA_FROM_WORKER: 'true' })).toBe(true);
    expect(ConfigurationManager.getServeSpaFromWorker({ SERVE_SPA_FROM_WORKER: 'TRUE' })).toBe(false);
    expect(ConfigurationManager.oauth2.getStateExpiryMinutes({})).toBe(15);
    expect(ConfigurationManager.caldav.getMaxCredentialsPerApplication({})).toBe(5);
    expect(ConfigurationManager.caldav.getDefaultCredentialExpiryDays({})).toBe(365);
    expect(ConfigurationManager.cleanup.getBatchSize({})).toBe(100);
  });

  it('allows the local auth bypass only for an allow-listed ENVIRONMENT', () => {
    expect(ConfigurationManager.auth.isBypassAllowed({})).toBe(false);
    expect(ConfigurationManager.auth.isBypassAllowed({ ENVIRONMENT: 'production' })).toBe(false);
    expect(ConfigurationManager.auth.isBypassAllowed({ ENVIRONMENT: 'staging' })).toBe(false);
    expect(ConfigurationManager.auth.isBypassAllowed({ ENVIRONMENT: 'prodcution' })).toBe(false);
    expect(ConfigurationManager.auth.isBypassAllowed({ ENVIRONMENT: ' Development ' })).toBe(true);
    expect(ConfigurationManager.auth.isBypassAllowed({ ENVIRONMENT: 'test' })).toBe(true);
    expect(ConfigurationManager.auth.getDevAuthEmail({ DEV_AUTH_EMAIL: '  ' })).toBeUndefined();
    expect(ConfigurationManager.auth.getTeamDomain({ TEAM_DOMAIN: 'https://team.cloudflareaccess.com/' })).toBe(
      'https://team.cloudflareaccess.com',
    );
  });

  it('generates OAuth2 state values, hashes state, and computes RFC 7636 PKCE challenges', async () => {
    // The kit's `@rexezuge/shared` OAuth2 PKCE helpers, which the authorization
    // service uses directly — there is no repo-local copy of these.
    expect(generateState()).toMatch(/^[\w-]{43}$/i);
    expect(generateCodeVerifier()).toMatch(/^[\w-]{86}$/i);
    await expect(getStateHash('state-value')).resolves.toMatch(/^[0-9a-f]{64}$/);
    await expect(getCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).resolves.toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('provides shared cryptographic and timestamp helpers', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-21T12:34:56Z'));

    expect(CryptoUtil.base64UrlEncode('bytes-value')).toBe('Ynl0ZXMtdmFsdWU');
    expect(CryptoUtil.toBase64Url(new Uint8Array([251, 255, 238]))).toBe('-__u');
    expect(CryptoUtil.randomBase64Url(16)).toMatch(/^[\w-]{22}$/i);
    await expect(CryptoUtil.sha256Hex('abc')).resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(TimestampUtil.getCurrentUnixTimestampInSeconds()).toBe(1_779_366_896);
    expect(TimestampUtil.addMinutes(100, 2)).toBe(220);
    expect(TimestampUtil.addDays(100, 2)).toBe(172_900);
    expect(UUIDUtil.getRandomUUID()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  });

  it('encrypts and decrypts API secrets with AES-GCM', async () => {
    // The kit's aes-gcm contract: base64 of exactly 32 bytes.
    const MASTER_KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
    const encrypted = await encryptSecret('client-secret', MASTER_KEY);

    expect(encrypted.ciphertext).toMatch(/^[A-Z0-9+/]+={0,2}$/i);
    expect(encrypted.iv).toMatch(/^[A-Z0-9+/]+={0,2}$/i);
    await expect(decryptSecret({ ciphertext: encrypted.ciphertext, iv: encrypted.iv }, MASTER_KEY)).resolves.toBe('client-secret');
    await expect(
      decryptSecret({ ciphertext: encrypted.ciphertext, iv: encrypted.iv }, 'AAAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8='),
    ).rejects.toThrow();
  });
});
