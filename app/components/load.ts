import { useEffect, useState } from "react";

/** What a page's request has come to. */
export type Loaded<T> =
  | { readonly state: "loading" }
  | { readonly state: "done"; readonly value: T }
  | { readonly state: "failed"; readonly error: Error };

/**
 * Runs `load` when the component mounts, when `keys` change, and on `reload`.
 * A reload keeps showing the last value until the new one arrives.
 */
export function useLoad<T>(
  load: () => Promise<T>,
  keys: unknown[] = [],
): Loaded<T> & { readonly reload: () => void; readonly reloading: boolean } {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });
  const [round, setRound] = useState(0);
  const [reloading, setReloading] = useState(false);
  useEffect(() => {
    let current = true;
    if (round === 0) {
      setLoaded({ state: "loading" });
    }
    load()
      .then(
        (value) => current && setLoaded({ state: "done", value }),
        (error: unknown) =>
          current &&
          setLoaded({
            state: "failed",
            error: error instanceof Error ? error : new Error(String(error)),
          }),
      )
      .finally(() => current && setReloading(false));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...keys, round]);
  return {
    ...loaded,
    reloading,
    reload: () => {
      setReloading(true);
      setRound((n) => n + 1);
    },
  };
}
