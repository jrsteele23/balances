// Tiny hash router plus an "unsaved changes" guard used by the Balances screen.

import { useEffect, useState } from 'preact/hooks';

export type Route =
  | { name: 'balances' }
  | { name: 'accounts' }
  | { name: 'types' }
  | { name: 'settings' }
  | { name: 'history'; id: number };

function parse(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/');
  switch (parts[0]) {
    case 'accounts': return { name: 'accounts' };
    case 'types': return { name: 'types' };
    case 'settings': return { name: 'settings' };
    case 'account': {
      const id = Number(parts[1]);
      if (Number.isInteger(id)) return { name: 'history', id };
      return { name: 'balances' };
    }
    default: return { name: 'balances' };
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

let dirty = false;
export const setDirty = (v: boolean) => { dirty = v; };

const DISCARD_MSG = 'You have unsaved balance changes. Discard them?';

/** onClick for in-app links: asks before leaving the Balances screen with edits. */
export function guardLink(e: MouseEvent) {
  if (dirty && !confirm(DISCARD_MSG)) {
    e.preventDefault();
    return;
  }
  dirty = false;
}

window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
