import { useEffect, useState } from "react";

export type Async<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

/** Runs a loader once per key and returns its state. Stale results are ignored after unmount. */
export function useAsync<T>(load: () => Promise<T>, key: string): Async<T> {
  const [state, setState] = useState<Async<T>>({ status: "loading" });
  useEffect(() => {
    let alive = true;
    setState({ status: "loading" });
    load()
      .then((data) => {
        if (alive) {
          setState({ status: "ready", data });
        }
      })
      .catch((err: unknown) => {
        if (alive) {
          setState({ status: "error", message: err instanceof Error ? err.message : String(err) });
        }
      });
    return () => {
      alive = false;
    };
    // The loader is identified by key; callers pass a stable key per resource.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
