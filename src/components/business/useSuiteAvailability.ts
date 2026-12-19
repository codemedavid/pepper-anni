// Asks the server once whether Business Management is enabled for this store. Other deployments of the
// codebase answer 404 (or are not deployed), so everything built on this stays hidden there.
import { useEffect, useState } from 'react';
import { EdgeError } from '../../lib/edgeApi';
import { pingSuite } from '../../lib/business/businessApi';

export type SuiteAvailability = 'checking' | 'enabled' | 'rotate' | 'hidden';

/** Pass `skip` when the caller already knows the answer (avoids a second request). */
export function useSuiteAvailability(skip = false): SuiteAvailability {
  const [availability, setAvailability] = useState<SuiteAvailability>('checking');

  useEffect(() => {
    if (skip) return undefined;
    let cancelled = false;
    pingSuite()
      .then((flags) => !cancelled && setAvailability(flags.enabled ? 'enabled' : 'hidden'))
      .catch((e: unknown) => {
        if (cancelled) return;
        // 403 = shared admin password must be changed first; anything else (not deployed, offline) hides it.
        setAvailability(e instanceof EdgeError && e.status === 403 ? 'rotate' : 'hidden');
      });
    return () => {
      cancelled = true;
    };
  }, [skip]);

  return availability;
}
