import { useCallback, useEffect, useState } from 'react';
import type { Route } from '../types';
import { parseRoute, routePath } from '../types';

export function useRouting() {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.pathname));

  useEffect(() => {
    const handlePopState = () => setRoute(parseRoute(location.pathname));
    addEventListener('popstate', handlePopState);
    return () => removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((next: Route) => {
    history.pushState(null, '', routePath(next));
    setRoute(next);
  }, []);

  const replaceRoute = useCallback((next: Route) => {
    history.replaceState(null, '', routePath(next));
    setRoute(next);
  }, []);

  return { route, navigate, replaceRoute };
}
