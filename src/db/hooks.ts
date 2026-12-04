import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { changeVersion, subscribeChanges, type ChangeTopic } from './changes';
import type { Db } from './types';

export function useDb(): Db {
  return useSQLiteContext() as unknown as Db;
}

/**
 * Runs a query and re-runs it whenever one of `topics` changes or `deps`
 * change. Keeps the previous data while reloading (no flicker).
 */
export function useQuery<T>(
  run: (db: Db) => Promise<T>,
  deps: unknown[],
  topics: readonly ChangeTopic[],
): { data: T | undefined; loading: boolean; error: Error | null; reload: () => void } {
  const db = useDb();
  const version = useSyncExternalStore(subscribeChanges, () => changeVersion(topics));
  const [data, setData] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [nonce, setNonce] = useState(0);
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    runRef
      .current(db)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, version, nonce, ...deps]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, loading, error, reload };
}
