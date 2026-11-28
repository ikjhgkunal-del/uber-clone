import { useEffect, useState, useCallback, useRef } from "react";
const always = () => true;
export default function usePolling(load, interval = 5000, shouldPoll = always) {
  const [state, setState] = useState({
    loader: load,
    data: null,
    error: "",
    loading: true,
  });
  const revision = useRef(0);
  const alive = useRef(false),
    pending = useRef(null),
    latest = useRef(load),
    last = useRef(null),
    predicate = useRef(shouldPoll);
  latest.current = load;
  predicate.current = shouldPoll;
  const refresh = useCallback(async () => {
    if (pending.current?.loader === load) return pending.current.promise;
    const request = { loader: load, promise: null };
    const startedAt = revision.current;
    request.promise = (async () => {
      try {
        const value = await load();
        if (
          alive.current &&
          latest.current === load &&
          startedAt === revision.current
        ) {
          last.current = value;
          setState({ loader: load, data: value, error: "", loading: false });
        }
        return value;
      } catch (e) {
        if (
          alive.current &&
          latest.current === load &&
          startedAt === revision.current
        )
          setState((old) => ({
            loader: load,
            data: old.loader === load ? old.data : null,
            error: e.message,
            loading: false,
          }));
        throw e;
      } finally {
        if (pending.current === request) pending.current = null;
      }
    })();
    pending.current = request;
    return request.promise;
  }, [load]);
  useEffect(() => {
    alive.current = true;
    last.current = null;
    void refresh().catch(() => {});
    const check = () => {
      if (
        document.visibilityState === "visible" &&
        predicate.current(last.current)
      )
        void refresh().catch(() => {});
    };
    const timer = setInterval(check, interval);
    document.addEventListener("visibilitychange", check);
    return () => {
      alive.current = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [refresh, interval]);
  const receive = useCallback(
    (value) => {
      if (!alive.current || latest.current !== load) return;
      revision.current++;
      last.current = value;
      setState({ loader: load, data: value, error: "", loading: false });
    },
    [load],
  );
  return {
    receive,
    ...(state.loader === load
      ? state
      : { data: null, error: "", loading: true }),
    refresh,
  };
}
