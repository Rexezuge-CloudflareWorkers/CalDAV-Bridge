import { describe, expect, it } from 'vitest';
import { formatExpiryTimestamp, formatTimestamp } from '~/lib/format';

describe('timestamp formatting', () => {
  // The API reports seconds; the UI formats them as dates. Reading them as
  // milliseconds would render every timestamp as 1970.
  const secondsAgo = (seconds: number): number => Math.floor(Date.now() / 1000) - seconds;

  it('reports an absent timestamp as never', () => {
    expect(formatTimestamp(null)).toBe('Never');
    expect(formatTimestamp(undefined)).toBe('Never');
    expect(formatExpiryTimestamp(null)).toBe('Never');
  });

  it('describes a just-now timestamp in seconds', () => {
    expect(formatTimestamp(secondsAgo(5))).toBe('Just now');
  });

  it('scales the unit with the elapsed time', () => {
    expect(formatTimestamp(secondsAgo(5 * 60))).toBe('5m ago');
    expect(formatTimestamp(secondsAgo(3 * 3600))).toBe('3h ago');
    expect(formatTimestamp(secondsAgo(2 * 86_400))).toBe('2d ago');
  });

  /**
   * The "expires soon" comparison is `diffMins < 1`, and a past timestamp has a
   * negative `diffMins` -- so an already-expired credential matched it and was
   * reported as expiring shortly. A user checking whether a credential still
   * works is told the opposite of the truth.
   */
  it('reports an elapsed expiry as expired, not as expiring soon', () => {
    expect(formatExpiryTimestamp(secondsAgo(60))).toBe('Expired');
    expect(formatExpiryTimestamp(secondsAgo(2 * 3600))).toBe('Expired');
    expect(formatExpiryTimestamp(secondsAgo(30 * 86_400))).toBe('Expired');
  });

  it('counts a future expiry down to the nearest unit', () => {
    // A minute is added to each bound so the value cannot round down across the
    // threshold while the test is running.
    const inFuture = (seconds: number): number => Math.floor(Date.now() / 1000) + seconds;

    expect(formatExpiryTimestamp(inFuture(30))).toBe('Expires soon');
    expect(formatExpiryTimestamp(inFuture(10 * 60 + 30))).toBe('Expires in 10m');
    expect(formatExpiryTimestamp(inFuture(5 * 3600 + 60))).toBe('Expires in 5h');
    expect(formatExpiryTimestamp(inFuture(3 * 86_400 + 60))).toBe('Expires in 3d');
  });
});
