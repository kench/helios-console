import { useEffect, useState } from "react";

import { config, type Config } from "../config";

/** The console's settings (`config.json`), once loaded; `undefined` until then or if it failed. */
export function useSettings(): Config | undefined {
  const [settings, setSettings] = useState<Config>();
  useEffect(() => {
    let current = true;
    config().then(
      (loaded) => current && setSettings(loaded),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  return settings;
}
