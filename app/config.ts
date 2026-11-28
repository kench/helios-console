/**
 * The console's settings: `/config.json`, which helios-cloud writes beside the
 * site at deploy time (its ConsoleConfig stack). For `npm run dev`, copy
 * `config.example.json` to `public/config.json` and fill it in.
 */

/** Where the Control API is and how to sign in. */
export interface Config {
  /** The Control API for browsers, without a trailing slash. */
  readonly apiUrl: string;
  readonly auth: {
    /** The identity provider's managed login, e.g. `https://x.auth.<region>.amazoncognito.com`. */
    readonly domain: string;
    /** The console's app client (public, no secret). */
    readonly clientId: string;
    /** RFC 8707's `resource`: the Control API's token audience. */
    readonly resource: string;
    /** The scopes to ask for. */
    readonly scopes: readonly string[];
  };
}

let loaded: Promise<Config> | undefined;

/** The settings, fetched once per page load. */
export function config(): Promise<Config> {
  loaded ??= fetch("/config.json", { cache: "no-store" })
    .then((response) => {
      if (!response.ok) {
        throw new Error(`config.json: HTTP ${response.status}`);
      }
      return response.json();
    })
    .then(parseConfig);
  return loaded;
}

/** `value` as a {@link Config}, or an error naming what's missing. */
export function parseConfig(value: unknown): Config {
  const object = value as Partial<Config> | null;
  const auth = object?.auth;
  const strings = [
    ["apiUrl", object?.apiUrl],
    ["auth.domain", auth?.domain],
    ["auth.clientId", auth?.clientId],
    ["auth.resource", auth?.resource],
  ] as const;
  for (const [name, field] of strings) {
    if (typeof field !== "string" || field === "") {
      throw new Error(`config.json: ${name} is missing`);
    }
  }
  if (
    !Array.isArray(auth?.scopes) ||
    !auth.scopes.every((s) => typeof s === "string")
  ) {
    throw new Error("config.json: auth.scopes is missing");
  }
  return {
    apiUrl: object!.apiUrl!.replace(/\/+$/, ""),
    auth: {
      domain: auth.domain!.replace(/\/+$/, ""),
      clientId: auth.clientId!,
      resource: auth.resource!,
      scopes: auth.scopes,
    },
  };
}
