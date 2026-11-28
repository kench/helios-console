import { listStreams, type StreamDescription } from "../api/client";
import { useLoad } from "../components/load";
import { Failure, Page, Table } from "../components/page";
import type { Route } from "./+types/device";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `${params.deviceId} · Helios console` }];
}

export default function Device({ params }: Route.ComponentProps) {
  const streams = useLoad(() => listStreams(params.deviceId), [params.deviceId]);
  return (
    <Page title={params.deviceId}>
      <h2 className="mb-2 text-lg font-medium text-gray-900 dark:text-gray-100">Streams</h2>
      {streams.state === "loading" && (
        <p className="text-gray-600 dark:text-gray-400">Loading streams…</p>
      )}
      {streams.state === "failed" && <Failure error={streams.error} />}
      {streams.state === "done" &&
        (streams.value.streams.length === 0 ? (
          <p className="text-gray-700 dark:text-gray-300">This device has no streams.</p>
        ) : (
          <Table head={["Stream", "Wanted", "Now", "Source", "Profile", "kbps", "Recording"]}>
            {streams.value.streams.map((stream) => (
              <StreamRow key={stream.streamId} stream={stream} />
            ))}
          </Table>
        ))}
    </Page>
  );
}

/**
 * One stream. Destinations aren't shown: they can hold an SRT passphrase,
 * which the console keeps hidden as heliosctl does.
 */
function StreamRow({ stream }: { stream: StreamDescription }) {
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
    </tr>
  );
}

/** A source as one short phrase: `test 848x480`, `camera 1`, `rtmp`. */
export function describeSource(source: unknown): string {
  if (source === null || typeof source !== "object") {
    return "–";
  }
  const [[kind, details] = ["?", {}]] = Object.entries(source);
  const fields = (details ?? {}) as Record<string, unknown>;
  const extra = fields["size"] ?? fields["camera"] ?? fields["key"];
  return extra === undefined ? kind : `${kind} ${String(extra)}`;
}
