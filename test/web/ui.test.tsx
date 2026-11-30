import { cleanup, render } from '@testing-library/react';
import { configureClassMerge } from '@rexezuge/web';
import { twMerge } from 'tailwind-merge';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConnectForm } from '~/components/applications/ConnectForm';
import { ConnectionBadge } from '~/components/ui/Badge';
import { ApplicationsView } from '~/components/views/ApplicationsView';

// `main.tsx` registers Tailwind's merger once at startup; the tests do the same so they see what the SPA renders.
beforeAll(() => configureClassMerge(twMerge));
afterAll(() => configureClassMerge(null));
afterEach(cleanup);

const noop = vi.fn();

describe('kit components in the SPA', () => {
  it('keeps the border and the focus ring of the form controls beside arbitrary colours', () => {
    const { container } = render(
      <ConnectForm
        displayName=""
        setDisplayName={noop}
        providerId="google-calendar"
        setProviderId={noop}
        clientId=""
        setClientId={noop}
        clientSecret=""
        setClientSecret={noop}
        onSubmit={noop}
        onCancel={noop}
        submitting={false}
      />,
    );
    const input = container.querySelector('input');
    expect(input?.className).toContain('border-[var(--color-border)]');
    expect(input?.className.split(/\s+/)).toContain('border');
    const card = container.firstElementChild;
    expect(card?.className.split(/\s+/)).toContain('border');
    expect(card?.className).toContain('border-[var(--color-border)]');
    const primary = container.querySelector('button');
    const classes = primary?.className.split(/\s+/) ?? [];
    expect(classes).toContain('focus-visible:ring-2');
    expect(classes).toContain('focus-visible:ring-[var(--color-accent)]');
  });

  it('renders the primary action as a primary button and a connection badge as a tone', () => {
    const { getAllByText } = render(
      <ApplicationsView user={{ limits: { maxApplicationsPerUser: 3 } } as never} applications={[]} onConnect={noop} onOpen={noop} />,
    );
    expect(getAllByText('Connect Calendar')[0]?.className).toContain('bg-[var(--color-accent)]');
    cleanup();
    const { getByText: badge } = render(<ConnectionBadge status="connected" />);
    expect(badge('Connected').className).toContain('bg-[var(--color-success-bg)]');
  });
});
