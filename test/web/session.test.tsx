import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SpaApp from '~/SpaApp';

/**
 * The session gate over the console: a signed-out visitor sees the Zero Trust sign-in, and a server failure must never
 * look like being signed out (it gets a retry screen instead).
 */
const fetchMock = vi.hoisted(() => vi.fn());

function envelope(status: number, type: string, message: string): Response {
  return Response.json({ Exception: { Type: type, Message: message } }, { status });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('SpaApp session gate', () => {
  it('shows the sign-in screen on 401', async () => {
    fetchMock.mockResolvedValue(envelope(401, 'Unauthorized', 'Authentication required.'));
    render(<SpaApp />);

    await waitFor(() => expect(screen.getByRole('button')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith('/user/me', expect.anything());
  });

  it('shows a retry screen, not the sign-in screen, on a 5xx', async () => {
    fetchMock.mockResolvedValue(envelope(500, 'InternalServerError', 'The server encountered an internal error.'));
    render(<SpaApp />);

    const retry = await screen.findByRole('button', { name: /retry|try again/i });
    fetchMock.mockResolvedValue(
      Response.json({
        userId: 'user-1',
        email: 'owner@example.com',
        limits: { maxApplicationsPerUser: 99, maxCalDavCredentialsPerApplication: 5, defaultCalDavCredentialExpiryDays: 365 },
      }),
    );
    retry.click();

    await waitFor(() => expect(screen.getByText('owner@example.com')).toBeTruthy());
  });
});
