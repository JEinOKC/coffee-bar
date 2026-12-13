import { useCallback, useEffect, useRef, useState } from 'react';
import { getIfChanged, get, say } from './api';

/** How often live screens ask for changes; the API answers 304 when nothing moved. */
export const POLL_MS = 2000;

interface Loaded<T> {
  data: T | undefined;
  error: string | undefined;
  reload: () => Promise<void>;
  set: (d: T) => void;
}

/** Loads a GET once, with a reload for after changes. */
export function useLoad<T>(path: string | undefined): Loaded<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await get<T>(path));
      setError(undefined);
    } catch (err) {
      setError(say(err));
    }
  }, [path]);
  useEffect(() => {
    setData(undefined);
    void reload();
  }, [reload]);
  return { data, error, reload, set: setData };
}

/** Polls a GET that supports ETags (the queue and one order) while the screen is open. */
export function usePoll<T>(path: string, ms = POLL_MS): Loaded<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const etag = useRef<string | undefined>(undefined);
  const reload = useCallback(async () => {
    try {
      const got = await getIfChanged<T>(path, etag.current);
      if (got) {
        etag.current = got.etag;
        setData(got.data);
      }
      setError(undefined);
    } catch (err) {
      setError(say(err));
    }
  }, [path]);
  useEffect(() => {
    etag.current = undefined;
    setData(undefined);
    void reload();
    const t = setInterval(() => {
      if (document.visibilityState !== 'hidden') void reload();
    }, ms);
    return () => clearInterval(t);
  }, [reload, ms]);
  const set = useCallback((d: T) => {
    etag.current = undefined;
    setData(d);
  }, []);
  return { data, error, reload, set };
}
