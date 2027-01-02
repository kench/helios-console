import { Fragment, useEffect, useState } from "react";
import { Link } from "react-router";

import {
  deviceLabel,
  getDevice,
  listStreams,
  type DeviceSummary,
  type StreamDescription,
} from "../api/client";
import { DeviceNameEditor } from "../components/device_name";
import { DevicePower } from "../components/device_power";
import { useLoad } from "../components/load";
import { useSettings } from "../components/settings";
import { StreamAction } from "../components/stream_action";
import { StreamEditor } from "../components/stream_editor";
import { ago, Location } from "../components/location";
import { Wifi } from "../components/wifi";
import { Hotspots } from "../components/hotspots";
import {
  buttonClass,
  Failure,
  Page,
  RefreshButton,
  Table,
} from "../components/page";
import type { Route } from "./+types/device";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `${params.deviceId} · Helios console` }];
}

export default function Device({ params }: Route.ComponentProps) {
  const settings = useSettings();
  const loaded = useLoad(() => getDevice(params.deviceId), [params.deviceId]);
  // The loaded device, replaced in place when it's renamed.
  const fetched = loaded.state === "done" ? loaded.value.device : undefined;
  const [device, setDevice] = useState<DeviceSummary>();
  useEffect(() => setDevice(fetched), [fetched]);
  const title = device === undefined ? params.deviceId : deviceLabel(device);
  useEffect(() => {
    document.title = `${title} · Helios console`;
  }, [title]);
  const streams = useLoad(
    () => listStreams(params.deviceId),
    [params.deviceId],
  );
  return (
    <Page title={title}>
      {/* A board's own console can't rename it: names live in the cloud. */}
      {device !== undefined && settings?.auth.kind === "oauth" && (
        <DeviceNameEditor device={device} onChange={setDevice} />
      )}
      {device?.connected === false && (
        <Offline since={device.connectionChangedAt} />
      )}
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-lg font-medium text-gray-900 dark:text-gray-100">
          Streams
        </h2>
        {streams.state !== "loading" && (
          <RefreshButton onClick={streams.reload} busy={streams.reloading} />
        )}
      </div>
      {streams.state === "loading" && (
        <p className="text-gray-600 dark:text-gray-400">Loading streams…</p>
      )}
      {streams.state === "failed" && <Failure error={streams.error} />}
      {streams.state === "done" &&
        ((streams.value?.streams ?? []).length === 0 ? (
          <p className="text-gray-700 dark:text-gray-300">
            This device has no streams.
          </p>
        ) : (
          <Streams
            deviceId={params.deviceId}
            initial={streams.value?.streams ?? []}
          />
        ))}
      <Wifi deviceId={params.deviceId} />
      <Hotspots deviceId={params.deviceId} />
      <Location deviceId={params.deviceId} />
      {/* Power commands go through the cloud: a board's own API has none. */}
      {device !== undefined && settings?.auth.kind === "oauth" && (
        <DevicePower device={device} />
      )}
    </Page>
  );
}

/** The streams, each updated in place as changes come back. */
function Streams({
  deviceId,
  initial,
}: {
  deviceId: string;
  initial: StreamDescription[];
}) {
  const [streams, setStreams] = useState(initial);
  const [editing, setEditing] = useState<string>();
  useEffect(() => setStreams(initial), [initial]);
  const replace = (changed: StreamDescription) =>
    setStreams((all) =>
      all.map((s) => (s.streamId === changed.streamId ? changed : s)),
    );
  return (
    <Table
      head={[
        "Stream",
        "Wanted",
        "Now",
        "Source",
        "Profile",
        "kbps",
        "Recording",
        "",
      ]}
    >
      {streams.map((stream) => (
        <Fragment key={stream.streamId}>
          <StreamRow stream={stream}>
            <div className="flex items-start gap-2">
              <StreamAction
                deviceId={deviceId}
                stream={stream}
                onChange={replace}
              />
              <button
                type="button"
                className={buttonClass}
                aria-expanded={editing === stream.streamId}
                onClick={() =>
                  setEditing((id) =>
                    id === stream.streamId ? undefined : stream.streamId,
                  )
                }
              >
                {editing === stream.streamId ? "Close" : "Edit"}
              </button>
              <Link
                to={`/devices/${encodeURIComponent(deviceId)}/streams/${encodeURIComponent(stream.streamId)}/metrics`}
                className={buttonClass}
              >
                Metrics
              </Link>
            </div>
          </StreamRow>
          {editing === stream.streamId && (
            <tr>
              <td colSpan={8} className="pb-4">
                <StreamEditor
                  deviceId={deviceId}
                  stream={stream}
                  onChange={replace}
                />
              </td>
            </tr>
          )}
        </Fragment>
      ))}
    </Table>
  );
}

/**
 * One stream. Destinations aren't shown: they can hold an SRT passphrase,
 * which the console keeps hidden as heliosctl does.
 */
function StreamRow({
  stream,
  children,
}: {
  stream: StreamDescription;
  children?: React.ReactNode;
}) {
  const reported = stream.reported;
  return (
    <tr>
      <td className="py-2 pr-4 font-mono">{stream.streamId}</td>
      <td className="py-2 pr-4">{stream.desired?.state ?? "–"}</td>
      <td className="py-2 pr-4">
        {reported?.state ?? "–"}
        {reported?.lastError && (
          <span className="block text-xs text-red-700 dark:text-red-400">
            {reported.lastError}
          </span>
        )}
      </td>
      <td className="py-2 pr-4">{describeSource(reported?.source)}</td>
      <td className="py-2 pr-4">{reported?.profile ?? "–"}</td>
      <td className="py-2 pr-4">{reported?.bitrateKbps ?? "–"}</td>
      <td className="py-2 pr-4">{reported?.recording?.state ?? "–"}</td>
      <td className="py-2 pr-4">{children}</td>
    </tr>
  );
}

/**
 * A source as one short phrase: `test 848x480`, `rtmp ingest`, and a camera
 * with its audio: `camera usb:1-1.3, own audio`, `camera usb:1-1.3, no audio`.
 */
export function describeSource(source: unknown): string {
  if (source === null || typeof source !== "object") {
    return "–";
  }
  const [[kind, details] = ["?", {}]] = Object.entries(source);
  const fields = (details ?? {}) as Record<string, unknown>;
  if (kind === "camera" && typeof fields["video"] === "string") {
    const video = fields["video"];
    const audio = fields["audio"];
    if (typeof audio !== "string") {
      return `camera ${video}, no audio`;
    }
    return audio === video
      ? `camera ${video}, own audio`
      : `camera ${video}, audio ${audio}`;
  }
  const extra = fields["size"] ?? fields["camera"] ?? fields["key"];
  return extra === undefined ? kind : `${kind} ${String(extra)}`;
}

/**
 * Says the device is offline (from the cloud's record of AWS IoT's connect and disconnect
 * events), so its streams, Wi-Fi networks and location below aren't taken for current: they're
 * what it last reported. A board's own console never gets here: it has no `connected`.
 */
function Offline({ since }: { since?: string }) {
  return (
    <p
      role="status"
      className="mb-4 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-300"
    >
      This device is offline
      {since === undefined ? "" : ` (disconnected ${ago(since)})`}. What's below
      is what it last reported, and changes can't reach it until it reconnects.
    </p>
  );
}
