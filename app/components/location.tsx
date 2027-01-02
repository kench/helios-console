import { useState } from "react";

import {
  ApiError,
  changeFailure,
  getLocation,
  listLocations,
  type DeviceLocation,
  type DeviceLocationRecord,
  type GpsFix,
  type NetworkLocation,
} from "../api/client";
import { buttonClass } from "./page";

/** A report older than this may not be current: the device may be off. */
export const STALE_MS = 10 * 60_000;

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago". */
export function ago(iso: string | undefined, now = Date.now()): string {
  const at = iso === undefined ? NaN : Date.parse(iso);
  if (Number.isNaN(at)) {
    return "at an unknown time";
  }
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  const unit = (n: number, word: string) =>
    `${n} ${word}${n === 1 ? "" : "s"} ago`;
  if (seconds < 60) return "just now";
  if (seconds < 3600) return unit(Math.round(seconds / 60), "minute");
  if (seconds < 86_400) return unit(Math.round(seconds / 3600), "hour");
  return unit(Math.round(seconds / 86_400), "day");
}

/** Links to the position in Google Maps and OpenStreetMap. */
export function mapLinks(latitude: number, longitude: number) {
  const lat = latitude.toFixed(6);
  const lon = longitude.toFixed(6);
  return {
    google: `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`,
    osm: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`,
  };
}

type State =
  | { readonly state: "hidden" }
  | { readonly state: "loading" }
  | { readonly state: "shown"; readonly location: DeviceLocation }
  | { readonly state: "failed"; readonly message: string };

/**
 * The device's GPS position and network position (from its Wi-Fi and
 * Bluetooth scan, LLD 18), and its location history (LLD 17), shown only after
 * "Show location": it's where the device physically is. The age of the report
 * and of the fix are shown, since a device that's off keeps its last report.
 * Maps open in a new tab (no map is embedded, so the page still makes no
 * third-party requests).
 */
export function Location({ deviceId }: { deviceId: string }) {
  const [view, setView] = useState<State>({ state: "hidden" });

  async function show() {
    setView({ state: "loading" });
    try {
      setView({ state: "shown", location: await getLocation(deviceId) });
    } catch (error) {
      setView({
        state: "failed",
        message:
          error instanceof ApiError && error.type === "DeviceStateUnavailable"
            ? "This device doesn't report a GPS position."
            : changeFailure(error),
      });
    }
  }

  return (
    <section className="mt-8 space-y-3" aria-label="Location">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium text-gray-900 dark:text-gray-100">
          Location
        </h2>
        {view.state === "shown" ? (
          <div className="flex gap-2">
            <button
              type="button"
              className={buttonClass}
              onClick={() => void show()}
            >
              Refresh
            </button>
            <button
              type="button"
              className={buttonClass}
              onClick={() => setView({ state: "hidden" })}
            >
              Hide location
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={buttonClass}
            disabled={view.state === "loading"}
            onClick={() => void show()}
          >
            {view.state === "loading" ? "Loading…" : "Show location"}
          </button>
        )}
      </div>
      {view.state === "hidden" && (
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Hidden: it's where the device physically is.
        </p>
      )}
      {view.state === "failed" && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {view.message}
        </p>
      )}
      {view.state === "shown" && (
        <>
          <Fix location={view.location} />
          {view.location.networkLocation && (
            <Network network={view.location.networkLocation} />
          )}
          <History deviceId={deviceId} />
        </>
      )}
    </section>
  );
}

function Fix({ location }: { location: DeviceLocation }) {
  const current = location.fix.mode !== "none" ? location.fix : undefined;
  const fix: GpsFix | undefined = current ?? location.lastFix;
  const reported = location.reportedAt;
  const stale =
    reported === undefined || Date.now() - Date.parse(reported) > STALE_MS;
  return (
    <div className="space-y-2 text-sm text-gray-900 dark:text-gray-100">
      {stale && (
        <p role="status" className="text-amber-700 dark:text-amber-400">
          The device last reported {ago(reported)}: it may be off, so this may
          not be where it is now.
        </p>
      )}
      {current === undefined && (
        <p className="text-amber-700 dark:text-amber-400">
          No fix now (
          {location.gpsd === "connected" ? "searching" : "GPS unavailable"})
          {fix ? ": this is the last known position." : "."}
        </p>
      )}
      {fix?.latitude !== undefined && fix.longitude !== undefined ? (
        <>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
            <dt className="text-gray-600 dark:text-gray-400">Position</dt>
            <dd className="font-mono">
              {fix.latitude.toFixed(6)}, {fix.longitude.toFixed(6)}
              {fix.horizontalErrorM !== undefined &&
                ` (± ${Math.round(fix.horizontalErrorM)} m)`}
            </dd>
            <dt className="text-gray-600 dark:text-gray-400">Fix</dt>
            <dd>
              {fix.mode}, {ago(fix.time)}
            </dd>
            {fix.quality !== undefined && (
              <>
                <dt className="text-gray-600 dark:text-gray-400">Quality</dt>
                <dd
                  className={
                    fix.quality === "poor"
                      ? "text-amber-700 dark:text-amber-400"
                      : undefined
                  }
                >
                  {fix.quality === "good"
                    ? "good"
                    : "poor: too few strong satellites, so it may be off by hundreds of metres"}
                </dd>
              </>
            )}
            {fix.altitudeM !== undefined && (
              <>
                <dt className="text-gray-600 dark:text-gray-400">Altitude</dt>
                <dd>{Math.round(fix.altitudeM)} m</dd>
              </>
            )}
            {fix.speedMps !== undefined && (
              <>
                <dt className="text-gray-600 dark:text-gray-400">Speed</dt>
                <dd>{(fix.speedMps * 3.6).toFixed(1)} km/h</dd>
              </>
            )}
            {location.satellites?.used !== undefined && (
              <>
                <dt className="text-gray-600 dark:text-gray-400">Satellites</dt>
                <dd>
                  {location.satellites.used} used
                  {location.satellites.visible !== undefined &&
                    ` of ${location.satellites.visible} visible`}
                </dd>
              </>
            )}
          </dl>
          <MapLinks latitude={fix.latitude} longitude={fix.longitude} />
        </>
      ) : (
        <p className="text-gray-700 dark:text-gray-300">
          The device hasn't reported a position.
        </p>
      )}
    </div>
  );
}

/** "2 Wi-Fi networks and 1 Bluetooth device". */
export function scanCounts(wifi: number, bluetooth: number): string {
  const count = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
  return `${count(wifi, "Wi-Fi network", "Wi-Fi networks")} and ${count(
    bluetooth,
    "Bluetooth device",
    "Bluetooth devices",
  )}`;
}

/** The position the cloud last found from the device's network scan. */
function Network({ network }: { network: NetworkLocation }) {
  const from = `from a scan of ${scanCounts(
    network.wifiAccessPoints,
    network.bluetoothBeacons,
  )}, ${ago(network.scannedAt)}`;
  return (
    <div className="space-y-2 text-sm text-gray-900 dark:text-gray-100">
      <h3 className="font-medium">Network location</h3>
      {network.result === "found" &&
      network.latitude !== undefined &&
      network.longitude !== undefined ? (
        <>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
            <dt className="text-gray-600 dark:text-gray-400">Position</dt>
            <dd className="font-mono">
              {network.latitude.toFixed(6)}, {network.longitude.toFixed(6)}
              {network.accuracyM !== undefined &&
                ` (± ${Math.round(network.accuracyM)} m)`}
            </dd>
            <dt className="text-gray-600 dark:text-gray-400">Source</dt>
            <dd>
              {network.provider}, {from}
            </dd>
          </dl>
          <MapLinks latitude={network.latitude} longitude={network.longitude} />
        </>
      ) : (
        <p className="text-gray-700 dark:text-gray-300">
          {network.provider} couldn't place the device {from}.
        </p>
      )}
    </div>
  );
}

type HistoryState =
  | { readonly state: "hidden" }
  | { readonly state: "loading"; readonly records: DeviceLocationRecord[] }
  | {
      readonly state: "shown";
      readonly records: DeviceLocationRecord[];
      readonly nextToken?: string;
    }
  | {
      readonly state: "failed";
      readonly records: DeviceLocationRecord[];
      readonly message: string;
    };

/** The device's past positions, newest first, a page of 100 at a time. */
function History({ deviceId }: { deviceId: string }) {
  const [view, setView] = useState<HistoryState>({ state: "hidden" });

  async function load(records: DeviceLocationRecord[], nextToken?: string) {
    setView({ state: "loading", records });
    try {
      const page = await listLocations(deviceId, nextToken);
      setView({
        state: "shown",
        records: [...records, ...page.locations],
        nextToken: page.nextToken,
      });
    } catch (error) {
      setView({ state: "failed", records, message: changeFailure(error) });
    }
  }

  if (view.state === "hidden") {
    return (
      <button
        type="button"
        className={buttonClass}
        onClick={() => void load([])}
      >
        Show history
      </button>
    );
  }
  const { records } = view;
  return (
    <div className="space-y-2 text-sm text-gray-900 dark:text-gray-100">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">History (last 30 days)</h3>
        <button
          type="button"
          className={buttonClass}
          onClick={() => setView({ state: "hidden" })}
        >
          Hide history
        </button>
      </div>
      {records.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="text-gray-600 dark:text-gray-400">
              <tr>
                <th className="py-1 pr-4 font-normal">Time</th>
                <th className="py-1 pr-4 font-normal">Source</th>
                <th className="py-1 pr-4 font-normal">Fix</th>
                <th className="py-1 pr-4 font-normal">Position</th>
                <th className="py-1 font-normal">Map</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record, index) => (
                <HistoryRow key={index} record={record} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {view.state === "shown" && records.length === 0 && (
        <p className="text-gray-700 dark:text-gray-300">
          No positions in the last 30 days.
        </p>
      )}
      {view.state === "failed" && (
        <p role="alert" className="text-red-700 dark:text-red-400">
          {view.message}
        </p>
      )}
      {view.state === "loading" && <p>Loading…</p>}
      {view.state === "shown" && view.nextToken !== undefined && (
        <button
          type="button"
          className={buttonClass}
          onClick={() => void load(records, view.nextToken)}
        >
          Load more
        </button>
      )}
    </div>
  );
}

function HistoryRow({ record }: { record: DeviceLocationRecord }) {
  const { fix } = record;
  const at = fix.time ?? record.receivedAt;
  const network = record.source === "network";
  return (
    <tr className="border-t border-gray-200 dark:border-gray-700">
      <td className="py-1 pr-4 whitespace-nowrap" title={at}>
        {new Date(at).toLocaleString()}
      </td>
      <td className="py-1 pr-4">{network ? "network" : "GPS"}</td>
      <td className="py-1 pr-4 whitespace-nowrap">
        {network ? "–" : fix.mode}
        {fix.quality === "poor" && (
          <span className="text-amber-700 dark:text-amber-400"> (poor)</span>
        )}
      </td>
      <td className="py-1 pr-4 font-mono whitespace-nowrap">
        {fix.latitude !== undefined && fix.longitude !== undefined
          ? `${fix.latitude.toFixed(6)}, ${fix.longitude.toFixed(6)}`
          : "–"}
        {fix.horizontalErrorM !== undefined &&
          ` (± ${Math.round(fix.horizontalErrorM)} m)`}
      </td>
      <td className="py-1">
        {fix.latitude !== undefined && fix.longitude !== undefined && (
          <MapLink href={mapLinks(fix.latitude, fix.longitude).osm}>
            OpenStreetMap
          </MapLink>
        )}
      </td>
    </tr>
  );
}

function MapLinks({
  latitude,
  longitude,
}: {
  latitude: number;
  longitude: number;
}) {
  const links = mapLinks(latitude, longitude);
  return (
    <p className="flex gap-4">
      <MapLink href={links.google}>Open in Google Maps</MapLink>
      <MapLink href={links.osm}>Open in OpenStreetMap</MapLink>
    </p>
  );
}

function MapLink({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-gray-400 underline-offset-2"
    >
      {children}
    </a>
  );
}
