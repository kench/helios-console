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
export type StreamChange = components["schemas"]["StartStreamResponseContent"];
export type GetStream = components["schemas"]["GetStreamResponseContent"];
export type RefusedSetting = components["schemas"]["RefusedSetting"];

/** A failed call: its HTTP status and, for a modeled error, its name. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** The error's name (`X-Amzn-Errortype`), e.g. `DeviceNotFound`. */
    readonly type: string | undefined,
    message: string,
    /** The error's body, for its details (a refusal's `refused`). */
    readonly body?: unknown,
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
export async function call<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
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
        ...(init.body === undefined
          ? {}
          : { "Content-Type": "application/json" }),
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
      throw new ApiError(response.status, type, String(message), body);
    }
    return body as T;
  }
}

/** ListDevices. */
export function listDevices(): Promise<ListDevices> {
  return call<ListDevices>("/v1/control/devices");
}

function streamPath(deviceId: string, streamId: string): string {
  return `/v1/control/devices/${encodeURIComponent(deviceId)}/streams/${encodeURIComponent(streamId)}`;
}

/** GetStream. */
export function getStream(
  deviceId: string,
  streamId: string,
): Promise<GetStream> {
  return call<GetStream>(streamPath(deviceId, streamId));
}

/** StartStream: the device applies it before answering. */
export function startStream(
  deviceId: string,
  streamId: string,
): Promise<StreamChange> {
  return call<StreamChange>(`${streamPath(deviceId, streamId)}/start`, {
    method: "POST",
    body: "{}",
  });
}

/** StopStream: the device applies it before answering. */
export function stopStream(
  deviceId: string,
  streamId: string,
): Promise<StreamChange> {
  return call<StreamChange>(`${streamPath(deviceId, streamId)}/stop`, {
    method: "POST",
    body: "{}",
  });
}

/** The refused settings in a StreamChangeRefused error, if it is one. */
export function refusals(error: unknown): RefusedSetting[] {
  if (!(error instanceof ApiError) || error.type !== "StreamChangeRefused") {
    return [];
  }
  const refused = (error.body as { refused?: unknown } | undefined)?.refused;
  return Array.isArray(refused) ? (refused as RefusedSetting[]) : [];
}

/** What to tell an operator about a failed change. */
export function changeFailure(error: unknown): string {
  if (error instanceof SignInNeeded) {
    return "Your sign-in ran out: sign in again.";
  }
  if (!(error instanceof ApiError)) {
    return error instanceof Error ? error.message : String(error);
  }
  switch (error.type) {
    case "DeviceUnreachable":
      return "The device didn't answer in time: it may be offline. Check the stream before trying again.";
    case "StreamChangeRefused":
      return "The device refused the change and changed nothing.";
    case "StreamNotFound":
      return "The device has no such stream any more.";
    case "RateLimited":
      return "Too many requests: wait a moment and try again.";
    default:
      return error.status === 403
        ? "Your sign-in doesn't allow changes."
        : error.message;
  }
}

/** ListStreams for `deviceId`. */
export function listStreams(deviceId: string): Promise<ListStreams> {
  return call<ListStreams>(
    `/v1/control/devices/${encodeURIComponent(deviceId)}/streams`,
  );
}
