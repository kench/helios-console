import { useState } from "react";

import {
  ApiError,
  changeFailure,
  getLocation,
  type DeviceLocation,
  type GpsFix,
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
 * The device's GPS position, shown only after "Show location": it's where
 * the device physically is. The age of the report and of the fix are shown,
 * since a device that's off keeps its last report. Maps open in a new tab
 * (no map is embedded, so the page still makes no third-party requests).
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
      {view.state === "shown" && <Fix location={view.location} />}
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
          <p className="flex gap-4">
            <MapLink href={mapLinks(fix.latitude, fix.longitude).google}>
              Open in Google Maps
            </MapLink>
            <MapLink href={mapLinks(fix.latitude, fix.longitude).osm}>
              Open in OpenStreetMap
            </MapLink>
          </p>
        </>
      ) : (
        <p className="text-gray-700 dark:text-gray-300">
          The device hasn't reported a position.
        </p>
      )}
    </div>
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
