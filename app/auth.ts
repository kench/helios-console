/**
 * Sign-in, two ways, as `config.json`'s `auth.kind` says:
 *
 * - `oauth` (the cloud console): the identity provider (Amazon Cognito's
 *   managed login), OAuth 2.0's authorization code grant with PKCE, for a
 *   public client. Every authorization asks for the Control API as RFC 8707's
 *   `resource`, so the access token's `aud` is the API and the API accepts it.
 *   Tokens live in this tab's session storage only (gone when the tab
 *   closes), are never logged and never go in a URL.
 * - `device` (the console a board serves, LLD 13): the board's password,
 *   traded for a session cookie the page can't read (HttpOnly). The console
 *   only remembers that it signed in, so it knows to show the pages.
 */

import { config, type Config, type OAuthSettings } from "./config";

/** The page that receives the authorization code. */
export const CALLBACK_PATH = "/auth/callback";

const TOKENS = "helios-console.tokens";
const PENDING = "helios-console.sign-in";
/** Set while this browser has a device session (the cookie itself is HttpOnly). */
const DEVICE = "helios-console.device-session";

/** The header the board's web module asks of every change, against cross-site requests. */
export const DEVICE_REQUEST_HEADER = { "X-Helios-Request": "1" } as const;

/** Refresh this long before the access token expires. */
const EARLY_MS = 60_000;

interface Tokens {
  readonly accessToken: string;
  readonly refreshToken?: string;
  /** When the access token expires, in milliseconds since the epoch. */
  readonly expiresAt: number;
}

/** What a sign-in started, kept until its callback. */
interface Pending {
  readonly state: string;
  readonly verifier: string;
  /** Where to go after signing in. */
  readonly returnTo: string;
}

function redirectUri(): string {
  return `${window.location.origin}${CALLBACK_PATH}`;
}

function read<T>(key: string): T | undefined {
  try {
    const text = sessionStorage.getItem(key);
    return text === null ? undefined : (JSON.parse(text) as T);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown): void {
  try {
    if (value === undefined) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Storage off (a private window): sign-in lasts until the page reloads.
  }
}

/** `bytes` random bytes, base64url without padding. */
export function randomString(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** The PKCE S256 challenge for `verifier`. */
export async function challengeOf(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return base64Url(new Uint8Array(digest));
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** The identity provider's settings, or an error on a board's console. */
function oauth(settings: Config): OAuthSettings {
  if (settings.auth.kind !== "oauth") {
    throw new Error("this console signs in with the device password");
  }
  return settings.auth;
}

/** The managed login URL for a sign-in with `state` and `challenge`. */
export function authorizeUrl(
  settings: OAuthSettings,
  redirect: string,
  state: string,
  challenge: string,
): string {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: settings.clientId,
    redirect_uri: redirect,
    scope: settings.scopes.join(" "),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    resource: settings.resource,
  });
  return `${settings.domain}/oauth2/authorize?${query}`;
}

/** Sends the browser to sign in, then back to `returnTo`. */
export async function signIn(returnTo = "/"): Promise<void> {
  const settings = oauth(await config());
  const pending: Pending = {
    state: randomString(),
    verifier: randomString(48),
    returnTo: returnTo.startsWith("/") ? returnTo : "/",
  };
  write(PENDING, pending);
  window.location.assign(
    authorizeUrl(
      settings,
      redirectUri(),
      pending.state,
      await challengeOf(pending.verifier),
    ),
  );
}

/**
 * Finishes a sign-in from the callback page's URL: checks the state, trades
 * the code for tokens, and returns where to go next.
 */
export async function completeSignIn(url: URL): Promise<string> {
  const pending = read<Pending>(PENDING);
  write(PENDING, undefined);
  const error = url.searchParams.get("error");
  if (error !== null) {
    throw new Error(
      url.searchParams.get("error_description") ?? `sign-in failed (${error})`,
    );
  }
  const code = url.searchParams.get("code");
  if (pending === undefined || code === null) {
    throw new Error("no sign-in was in progress in this tab");
  }
  if (url.searchParams.get("state") !== pending.state) {
    throw new Error("the sign-in response doesn't match this tab's sign-in");
  }
  const settings = oauth(await config());
  write(
    TOKENS,
    await tokenRequest(settings, {
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(),
      code_verifier: pending.verifier,
    }),
  );
  return pending.returnTo;
}

async function tokenRequest(
  settings: OAuthSettings,
  form: Record<string, string>,
  refreshToken?: string,
): Promise<Tokens> {
  const response = await fetch(`${settings.domain}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: settings.clientId, ...form }),
  });
  const body = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  if (!response.ok || typeof body["access_token"] !== "string") {
    throw new Error(
      `sign-in failed (${String(body["error"] ?? response.status)})`,
    );
  }
  const expiresIn =
    typeof body["expires_in"] === "number" ? body["expires_in"] : 3600;
  return {
    accessToken: body["access_token"],
    refreshToken:
      typeof body["refresh_token"] === "string"
        ? body["refresh_token"]
        : refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
  };
}

/** Whether this tab has a sign-in (it may still need refreshing, or have run out). */
export function signedIn(): boolean {
  return read<Tokens>(TOKENS) !== undefined || deviceSession();
}

function deviceSession(): boolean {
  try {
    return localStorage.getItem(DEVICE) === "1";
  } catch {
    return false;
  }
}

/** Forgets the device session: the board refused its cookie, or it was signed out. */
export function forgetDeviceSession(): void {
  try {
    localStorage.removeItem(DEVICE);
  } catch {
    // Storage off: nothing was kept.
  }
}

/** Why a device sign-in failed, in words for the form. */
export class DeviceSignInFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeviceSignInFailed";
  }
}

/**
 * Signs in to the board with its device password: the board answers with an
 * HttpOnly session cookie. The password is sent once, in the body, and never
 * kept.
 */
export async function deviceSignIn(password: string): Promise<void> {
  const settings = await config();
  const response = await fetch(`${settings.apiUrl}/v1/local/session`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...DEVICE_REQUEST_HEADER },
    body: JSON.stringify({ password }),
  });
  if (response.ok) {
    try {
      localStorage.setItem(DEVICE, "1");
    } catch {
      // Storage off: signed in until the page reloads.
    }
    return;
  }
  if (response.status === 401) {
    throw new DeviceSignInFailed("That's not this board's password.");
  }
  if (response.status === 429) {
    const wait = Number(response.headers.get("Retry-After") ?? "1");
    throw new DeviceSignInFailed(
      `Too many wrong passwords: wait ${wait} s, then try again.`,
    );
  }
  throw new DeviceSignInFailed(`Sign-in failed (HTTP ${response.status}).`);
}

/**
 * A current access token, refreshed if it's about to expire; `undefined` if
 * this tab isn't signed in or the refresh was refused (signed out then).
 */
export async function accessToken(force = false): Promise<string | undefined> {
  const tokens = read<Tokens>(TOKENS);
  if (tokens === undefined) {
    return undefined;
  }
  if (!force && tokens.expiresAt - EARLY_MS > Date.now()) {
    return tokens.accessToken;
  }
  if (tokens.refreshToken === undefined) {
    write(TOKENS, undefined);
    return undefined;
  }
  try {
    const refreshed = await tokenRequest(
      oauth(await config()),
      { grant_type: "refresh_token", refresh_token: tokens.refreshToken },
      tokens.refreshToken,
    );
    write(TOKENS, refreshed);
    return refreshed.accessToken;
  } catch {
    write(TOKENS, undefined);
    return undefined;
  }
}

/**
 * Signs out: on a board, ends the device session; in the cloud, revokes the
 * refresh token, forgets the tokens and signs out of the managed login.
 */
export async function signOut(): Promise<void> {
  const loaded = await config();
  if (loaded.auth.kind === "device") {
    forgetDeviceSession();
    await fetch(`${loaded.apiUrl}/v1/local/session`, {
      method: "DELETE",
      credentials: "same-origin",
      headers: DEVICE_REQUEST_HEADER,
    }).catch(() => undefined);
    window.location.assign("/");
    return;
  }
  const settings = oauth(loaded);
  const tokens = read<Tokens>(TOKENS);
  write(TOKENS, undefined);
  if (tokens?.refreshToken !== undefined) {
    await fetch(`${settings.domain}/oauth2/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: settings.clientId,
        token: tokens.refreshToken,
      }),
    }).catch(() => undefined);
  }
  const query = new URLSearchParams({
    client_id: settings.clientId,
    logout_uri: `${window.location.origin}/`,
  });
  window.location.assign(`${settings.domain}/logout?${query}`);
}
