/**
 * The Control API for browsers, with the signed-in user's access token. Types
 * come from the contract's OpenAPI file (`npm run api:types`).
 */

import { accessToken } from "../auth";
import { config } from "../config";
import type { components } from "./schema";

export type DeviceSummary = components["schemas"]["DeviceSummary"];
export type StreamDescription = components["schemas"]["StreamDescription"];
export type ListDevices = components["schemas"]["ListDevicesResponseContent"];
export type ListStreams = components["schemas"]["ListStreamsResponseContent"];

/** A failed call: its HTTP status and, for a modeled error, its name. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** The error's name (`X-Amzn-Errortype`), e.g. `DeviceNotFound`. */
    readonly type: string | undefined,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Raised when there's no sign-in, or it has run out. */
export class SignInNeeded extends Error {
  constructor() {
    super("sign in to continue");
    this.name = "SignInNeeded";
  }
}

/** Calls `path` (`/v1/control/...`) and returns its JSON body. */
export async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const settings = await config();
  let token = await accessToken();
  for (let attempt = 0; ; attempt++) {
    if (token === undefined) {
      throw new SignInNeeded();
    }
    const response = await fetch(`${settings.apiUrl}${path}`, {
      ...init,
      headers: {
        ...init.headers,
        Authorization: `Bearer ${token}`,
        ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
    });
    // An access token the API refused (expired early, or revoked): refresh
    // once and retry.
    if (response.status === 401 && attempt === 0) {
      token = await accessToken(true);
      continue;
    }
    const body = await response.json().catch(() => undefined);
    if (!response.ok) {
      const type = response.headers.get("X-Amzn-Errortype")?.split(":")[0];
      const message =
        (body as { message?: unknown } | undefined)?.message ??
        (response.status === 403
          ? "Your sign-in doesn't allow this."
          : `HTTP ${response.status}`);
      throw new ApiError(response.status, type, String(message));
    }
    return body as T;
  }
}

/** ListDevices. */
export function listDevices(): Promise<ListDevices> {
  return call<ListDevices>("/v1/control/devices");
}

/** ListStreams for `deviceId`. */
export function listStreams(deviceId: string): Promise<ListStreams> {
  return call<ListStreams>(
    `/v1/control/devices/${encodeURIComponent(deviceId)}/streams`,
  );
}
