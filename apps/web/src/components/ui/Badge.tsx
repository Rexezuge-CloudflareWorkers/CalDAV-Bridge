import { Badge } from '@rexezuge/web';
import type { BadgeVariant } from '@rexezuge/web';
import type { ApplicationStatus } from '../../types';

function variantFor(status: ApplicationStatus): BadgeVariant {
  switch (status) {
    case 'connected': {
      return 'success';
    }
    case 'error': {
      return 'error';
    }
    case 'draft': {
      return 'warning';
    }
    default: {
      return 'neutral';
    }
  }
}

function label(status: string): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function ConnectionBadge({ status }: { status: ApplicationStatus }) {
  return <Badge variant={variantFor(status)}>{label(status)}</Badge>;
}
