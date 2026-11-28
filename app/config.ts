/**
 * The console's settings: `/config.json`. In the cloud, helios-cloud writes it
 * beside the site at deploy time (its ConsoleConfig stack). On a board,
 * Helios's web module answers it (LLD 13): `{"apiUrl": "", "auth": {"kind":
 * "device"}, "name": ...}`. For `npm run dev`, copy `config.example.json` to
 * `public/config.json` and fill it in.
 */

/** Sign-in through the identity provider (the cloud console). */
export interface OAuthSettings {
  readonly kind: "oauth";
  /** The identity provider's managed login, e.g. `https://x.auth.<region>.amazoncognito.com`. */
  readonly domain: string;
  /** The console's app client (public, no secret). */
  readonly clientId: string;
  /** RFC 8707's `resource`: the Control API's token audience. */
  readonly resource: string;
  /** The scopes to ask for. */
  readonly scopes: readonly string[];
}

/** Sign-in with the board's device password (the console a board serves). */
export interface DeviceSettings {
  readonly kind: "device";
}

/** Where the Control API is and how to sign in. */
export interface Config {
  /** The Control API for browsers, without a trailing slash; `""` for the page's own origin. */
  readonly apiUrl: string;
  readonly auth: OAuthSettings | DeviceSettings;
  /** The board's short name, on a board. */
  readonly name?: string;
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
  const object = value as {
    apiUrl?: unknown;
    name?: unknown;
    auth?: Partial<OAuthSettings> | { kind?: unknown };
  } | null;
  if (object?.auth?.kind === "device") {
    const apiUrl = typeof object.apiUrl === "string" ? object.apiUrl : "";
    return {
      apiUrl: apiUrl.replace(/\/+$/, ""),
      auth: { kind: "device" },
      ...(typeof object.name === "string" && object.name !== ""
        ? { name: object.name }
        : {}),
    };
  }
  const auth = object?.auth as Partial<OAuthSettings> | undefined;
  if (auth?.kind !== undefined && auth.kind !== "oauth") {
    throw new Error(`config.json: auth.kind ${String(auth.kind)} is unknown`);
  }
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
    apiUrl: (object!.apiUrl as string).replace(/\/+$/, ""),
    auth: {
      kind: "oauth",
      domain: auth.domain!.replace(/\/+$/, ""),
      clientId: auth.clientId!,
      resource: auth.resource!,
      scopes: auth.scopes,
    },
  };
}
