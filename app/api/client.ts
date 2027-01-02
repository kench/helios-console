/**
 * The Control API for browsers, with the signed-in user's access token. Types
 * come from the contract's OpenAPI file (`npm run api:types`).
 */

import {
  accessToken,
  DEVICE_REQUEST_HEADER,
  forgetDeviceSession,
} from "../auth";
import { config } from "../config";
import type { components } from "./schema";

export type DeviceSummary = components["schemas"]["DeviceSummary"];
export type StreamDescription = components["schemas"]["StreamDescription"];
export type ListDevices = components["schemas"]["ListDevicesResponseContent"];
export type GetDevice = components["schemas"]["GetDeviceResponseContent"];
export type ListStreams = components["schemas"]["ListStreamsResponseContent"];
export type StreamChange = components["schemas"]["StartStreamResponseContent"];
export type GetStream = components["schemas"]["GetStreamResponseContent"];
export type RefusedSetting = components["schemas"]["RefusedSetting"];
export type UpdateStreamInput =
  components["schemas"]["UpdateStreamRequestContent"];
export type Source = components["schemas"]["Source"];
export type ProfileDescription = components["schemas"]["ProfileDescription"];
export type Input = components["schemas"]["Input"];
export type WifiNetwork = components["schemas"]["WifiNetwork"];
export type ListWifiNetworks =
  components["schemas"]["ListWifiNetworksResponseContent"];
export type Hotspot = components["schemas"]["Hotspot"];
export type ListHotspots =
  components["schemas"]["ListHotspotsResponseContent"];
export type HotspotVendor = components["schemas"]["HotspotVendor"];
export type Uplink = components["schemas"]["Uplink"];
export type ListUplinks =
  components["schemas"]["GetDeviceUplinksResponseContent"];
export type DevicePowerAction = components["schemas"]["DevicePowerAction"];
export type DevicePowerChange =
  components["schemas"]["RebootDeviceResponseContent"];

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
  if (settings.auth.kind === "device") {
    return deviceCall<T>(settings.apiUrl, path, init);
  }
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
    return answer<T>(response);
  }
}

/**
 * A call to the board's own API (LLD 13): its session cookie goes with it
 * (same origin), and every change carries the header the board asks for.
 */
async function deviceCall<T>(
  apiUrl: string,
  path: string,
  init: RequestInit,
): Promise<T> {
  const change = (init.method ?? "GET") !== "GET";
  const response = await fetch(`${apiUrl}${path}`, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...init.headers,
      ...(change ? DEVICE_REQUEST_HEADER : {}),
      ...(init.body === undefined
        ? {}
        : { "Content-Type": "application/json" }),
    },
  });
  if (response.status === 401) {
    // The session ran out, or the board restarted (sessions are in memory).
    forgetDeviceSession();
    throw new SignInNeeded();
  }
  return answer<T>(response);
}

async function answer<T>(response: Response): Promise<T> {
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

/** UpdateStream: only the settings in `changes` change; the device applies all or none. */
export function updateStream(
  deviceId: string,
  streamId: string,
  changes: UpdateStreamInput,
): Promise<StreamChange> {
  return call<StreamChange>(streamPath(deviceId, streamId), {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

/**
 * SetStreamDestination. `url` can hold an SRT passphrase: it's sent in the
 * body only, never logged or kept by the console.
 */
export function setDestination(
  deviceId: string,
  streamId: string,
  url: string,
): Promise<StreamChange> {
  return call<StreamChange>(`${streamPath(deviceId, streamId)}/destination`, {
    method: "PUT",
    body: JSON.stringify({ url }),
  });
}

function devicePath(deviceId: string): string {
  return `/v1/control/devices/${encodeURIComponent(deviceId)}`;
}

/** GetDevice: its record (with its name, if it has one) and modules. */
export function getDevice(deviceId: string): Promise<GetDevice> {
  return call<GetDevice>(devicePath(deviceId));
}

/**
 * SetDeviceName: a label for people in the device's record, not a change to
 * the device, so it works while the device is offline.
 */
export function setDeviceName(
  deviceId: string,
  name: string,
): Promise<{ device: DeviceSummary }> {
  return call(`${devicePath(deviceId)}/name`, {
    method: "PUT",
    body: JSON.stringify({ name }),
  });
}

/** DeleteDeviceName: the device shows its thing name again. */
export function deleteDeviceName(
  deviceId: string,
): Promise<{ device: DeviceSummary }> {
  return call(`${devicePath(deviceId)}/name`, { method: "DELETE" });
}

/** What to call a device: its name, or its thing name if it has none. */
export function deviceLabel(device: DeviceSummary): string {
  return device.name ?? device.thingName;
}

/** ListProfiles: the encoding profiles the device defines. */
export function listProfiles(
  deviceId: string,
): Promise<{ profiles: ProfileDescription[] }> {
  return call(`${devicePath(deviceId)}/profiles`);
}

/** ListInputs: what the device can stream from. */
export function listInputs(deviceId: string): Promise<{ inputs: Input[] }> {
  return call(`${devicePath(deviceId)}/inputs`);
}

/** ListWifiNetworks: the networks the device is set to join. */
export function listWifi(deviceId: string): Promise<ListWifiNetworks> {
  return call<ListWifiNetworks>(`${devicePath(deviceId)}/wifi/networks`);
}

/**
 * SetWifiNetwork: adds or replaces a network. The cloud seals the passphrase
 * to the device's key before sending it; the console never keeps it.
 */
export function setWifi(
  deviceId: string,
  network: { ssid: string; passphrase?: string; hidden: boolean },
): Promise<{ network?: WifiNetwork }> {
  return call(`${devicePath(deviceId)}/wifi/networks`, {
    method: "PUT",
    body: JSON.stringify(network),
  });
}

/** DeleteWifiNetwork: whether the device had it. */
export function deleteWifi(
  deviceId: string,
  ssid: string,
): Promise<{ removed: boolean }> {
  return call(
    `${devicePath(deviceId)}/wifi/networks?${new URLSearchParams({ ssid })}`,
    { method: "DELETE" },
  );
}

/** ListHotspots: the mobile hotspots the device reads cellular signal from. */
export function listHotspots(deviceId: string): Promise<ListHotspots> {
  return call<ListHotspots>(`${devicePath(deviceId)}/cellular/hotspots`);
}

/**
 * SetHotspot: adds or replaces a hotspot. The cloud seals the management
 * secret to the device's key before sending it; the console never keeps it.
 */
export function setHotspot(
  deviceId: string,
  hotspot: {
    name: string;
    vendor: HotspotVendor;
    interface: string;
    host?: string;
    port?: number;
    credential?: { username?: string; secret: string };
  },
): Promise<{ hotspot?: Hotspot }> {
  return call(`${devicePath(deviceId)}/cellular/hotspots`, {
    method: "PUT",
    body: JSON.stringify(hotspot),
  });
}

/** DeleteHotspot: whether the device had it. */
export function deleteHotspot(
  deviceId: string,
  name: string,
): Promise<{ removed: boolean }> {
  return call(
    `${devicePath(deviceId)}/cellular/hotspots?${new URLSearchParams({ name })}`,
    { method: "DELETE" },
  );
}

/**
 * GetDeviceUplinks: the device's network interfaces, each with its IPv4
 * addresses. The hotspots UI shows these so an operator can tell which
 * interface reaches a hotspot and infer its management address.
 */
export function listUplinks(deviceId: string): Promise<ListUplinks> {
  return call<ListUplinks>(`${devicePath(deviceId)}/uplinks`);
}

export type DeviceLocation =
  components["schemas"]["GetDeviceLocationResponseContent"];
export type GpsFix = components["schemas"]["GpsFix"];
export type NetworkLocation = components["schemas"]["NetworkLocation"];
export type DeviceLocationRecord =
  components["schemas"]["DeviceLocationRecord"];
export type ListDeviceLocations =
  components["schemas"]["ListDeviceLocationsResponseContent"];

/**
 * GetDeviceLocation: the GPS fix the device last reported, and the position
 * the cloud last found from its Wi-Fi and Bluetooth scan (LLD 18).
 */
export function getLocation(deviceId: string): Promise<DeviceLocation> {
  return call<DeviceLocation>(`${devicePath(deviceId)}/location`);
}

/**
 * ListDeviceLocations: one page of the device's past positions (GPS fixes and
 * network positions), newest first, from its last 30 days (LLD 17).
 */
export function listLocations(
  deviceId: string,
  nextToken?: string,
): Promise<ListDeviceLocations> {
  const search = new URLSearchParams({ maxResults: "100" });
  if (nextToken !== undefined) {
    search.set("nextToken", nextToken);
  }
  return call<ListDeviceLocations>(
    `${devicePath(deviceId)}/locations?${search}`,
  );
}

/**
 * RebootDevice or PowerOffDevice. Without `force`, the device refuses while a
 * stream is live (DevicePowerRefused; see {@link powerRefusal}). Never retried:
 * a request that timed out may have taken the device down.
 */
export function powerDevice(
  deviceId: string,
  action: DevicePowerAction,
  force: boolean,
): Promise<DevicePowerChange> {
  const verb = action === "reboot" ? "reboot" : "power-off";
  return call<DevicePowerChange>(`${devicePath(deviceId)}/${verb}`, {
    method: "POST",
    body: JSON.stringify({ force }),
  });
}

/** A DevicePowerRefused error's reason and live streams, if it is one. */
export function powerRefusal(
  error: unknown,
): { reason: string; liveStreams: string[] } | undefined {
  if (!(error instanceof ApiError) || error.type !== "DevicePowerRefused") {
    return undefined;
  }
  const body = (error.body ?? {}) as {
    reason?: unknown;
    liveStreams?: unknown;
  };
  return {
    reason: typeof body.reason === "string" ? body.reason : "",
    liveStreams: Array.isArray(body.liveStreams)
      ? body.liveStreams.filter((s): s is string => typeof s === "string")
      : [],
  };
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
    case "DeviceNotFound":
      return "There's no such device any more.";
    case "RateLimited":
      return "Too many requests: wait a moment and try again.";
    case "WifiNetworkRefused":
      return `The device refused the Wi-Fi change (${wifiReason(error)}).`;
    case "HotspotRefused":
      return `The device refused the hotspot change (${hotspotReason(error)}).`;
    case "DeviceStateUnavailable":
      return `The device can't take this: ${error.message}`;
    case "DevicePowerRefused":
      return powerRefusal(error)?.reason === "unsupported"
        ? "The device's Helios has no power commands: update it first."
        : "The device refused because streams are live, and changed nothing.";
    case "ValidationException":
    case "InvalidDestination":
    case "SettingUnavailable":
      return error.message;
    default:
      return error.status === 403
        ? "Your sign-in doesn't allow changes."
        : error.message;
  }
}

/** A WifiNetworkRefused error's reason, in words. */
function wifiReason(error: ApiError): string {
  const reason = (error.body as { reason?: unknown } | undefined)?.reason;
  const words: Record<string, string> = {
    no_adapter: "it has no Wi-Fi adapter",
    too_many: "it already keeps the most networks it can, 16",
    invalid_ssid: "the network name isn't valid",
    invalid_passphrase: "the passphrase isn't valid",
    secret_unreadable: "it couldn't open the sealed passphrase",
    no_secrets_key: "it has no key to seal the passphrase to; nothing was sent",
    unsupported: "its Helios has no Wi-Fi commands",
    apply_failed: "it couldn't apply it",
  };
  return typeof reason === "string" ? (words[reason] ?? reason) : error.message;
}

/** A HotspotRefused error's reason, in words. */
function hotspotReason(error: ApiError): string {
  const reason = (error.body as { reason?: unknown } | undefined)?.reason;
  const words: Record<string, string> = {
    invalid_name: "the name isn't valid",
    invalid_interface: "the interface isn't valid",
    invalid_host: "the management address isn't valid",
    invalid_port: "the port isn't valid",
    too_many: "it already keeps the most hotspots it can, 16",
    secret_unreadable: "it couldn't open the sealed credential",
    no_secrets_key:
      "it has no key to seal the credential to; nothing was sent",
    unsupported: "its Helios has no cellular commands",
  };
  return typeof reason === "string" ? (words[reason] ?? reason) : error.message;
}

/** ListStreams for `deviceId`. */
export function listStreams(deviceId: string): Promise<ListStreams> {
  return call<ListStreams>(
    `/v1/control/devices/${encodeURIComponent(deviceId)}/streams`,
  );
}

export type StreamSession = components["schemas"]["StreamSession"];
export type MetricsWindow = components["schemas"]["MetricsWindowEntry"];
export type WindowLink = components["schemas"]["WindowLink"];
export type MetricsStep = components["schemas"]["MetricsStep"];
export type GetStreamMetrics =
  components["schemas"]["GetStreamMetricsResponseContent"];
export type ListStreamSessions =
  components["schemas"]["ListStreamSessionsResponseContent"];

/** GetStreamMetrics's options: which session, and which of its windows. */
export interface StreamMetricsQuery {
  /** The session; the stream's latest when absent. */
  readonly sessionId?: string;
  /** Whether to include the session's windows. */
  readonly windows?: boolean;
  /** Only windows with a higher `seq`. */
  readonly afterSeq?: number;
  /** Merges windows into buckets of this length; absent, each window as sent. */
  readonly step?: MetricsStep;
  readonly nextToken?: string;
  /** At most 500. */
  readonly maxResults?: number;
}

/** GetStreamMetrics: one page of a session's summary and windows. */
export function getStreamMetrics(
  deviceId: string,
  streamId: string,
  query: StreamMetricsQuery = {},
): Promise<GetStreamMetrics> {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined) {
      search.set(name, String(value));
    }
  }
  const suffix = search.size === 0 ? "" : `?${search}`;
  return call<GetStreamMetrics>(
    `${streamPath(deviceId, streamId)}/metrics${suffix}`,
  );
}

/**
 * GetStreamMetrics with every page of windows: the session's summary (from the
 * last page) and all its windows after `afterSeq`, in order.
 */
export async function getAllStreamMetrics(
  deviceId: string,
  streamId: string,
  query: Omit<StreamMetricsQuery, "windows" | "nextToken" | "maxResults">,
): Promise<{ session: StreamSession; windows: MetricsWindow[] }> {
  const windows: MetricsWindow[] = [];
  let nextToken: string | undefined;
  for (;;) {
    const page = await getStreamMetrics(deviceId, streamId, {
      ...query,
      windows: true,
      maxResults: 500,
      nextToken,
    });
    windows.push(...(page.windows ?? []));
    nextToken = page.nextToken;
    if (nextToken === undefined) {
      return { session: page.session, windows };
    }
  }
}

/** ListStreamSessions: one page of a stream's sessions, newest first. */
export function listStreamSessions(
  deviceId: string,
  streamId: string,
  nextToken?: string,
): Promise<ListStreamSessions> {
  const search = new URLSearchParams({ maxResults: "100" });
  if (nextToken !== undefined) {
    search.set("nextToken", nextToken);
  }
  return call<ListStreamSessions>(
    `${streamPath(deviceId, streamId)}/sessions?${search}`,
  );
}
