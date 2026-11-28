import { useState } from "react";

import {
  changeFailure,
  getStream,
  refusals,
  startStream,
  stopStream,
  type RefusedSetting,
  type StreamDescription,
} from "../api/client";
import { buttonClass } from "./page";

/** Reported states a stream settles in after a start or a stop. */
const SETTLED = new Set(["live", "stopped", "failed"]);

/** How long to follow a stream after a change, and how often to look. */
const FOLLOW_MS = 30_000;
const POLL_MS = 2_000;

type Progress =
  | { readonly state: "idle" }
  | { readonly state: "sending" }
  | { readonly state: "following"; readonly since: number }
  | {
      readonly state: "failed";
      readonly message: string;
      readonly refused: RefusedSetting[];
    }
  | { readonly state: "timeout" };

/**
 * Start or Stop for one stream: asks first (a stop takes the stream off air),
 * sends the command, then follows the stream until it's live, stopped or
 * failed, or 30 seconds pass, as heliosctl's --wait does.
 */
export function StreamAction({
  deviceId,
  stream,
  onChange,
  confirm = (message) => window.confirm(message),
}: {
  deviceId: string;
  stream: StreamDescription;
  onChange: (stream: StreamDescription) => void;
  confirm?: (message: string) => boolean;
}) {
  const [progress, setProgress] = useState<Progress>({ state: "idle" });
  const start = stream.desired?.state !== "live";
  const busy = progress.state === "sending" || progress.state === "following";

  async function run() {
    const question = start
      ? `Start ${stream.streamId} on ${deviceId}?`
      : `Stop ${stream.streamId} on ${deviceId}? It goes off air.`;
    if (!confirm(question)) {
      return;
    }
    setProgress({ state: "sending" });
    try {
      const change = await (start ? startStream : stopStream)(
        deviceId,
        stream.streamId,
      );
      let current = change.stream ?? stream;
      onChange(current);
      const since = Date.now();
      setProgress({ state: "following", since });
      while (
        !SETTLED.has(current.reported?.state ?? "") &&
        Date.now() - since < FOLLOW_MS
      ) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        current =
          (await getStream(deviceId, stream.streamId)).stream ?? current;
        onChange(current);
      }
      setProgress(
        SETTLED.has(current.reported?.state ?? "")
          ? { state: "idle" }
          : { state: "timeout" },
      );
    } catch (error) {
      setProgress({
        state: "failed",
        message: changeFailure(error),
        refused: refusals(error),
      });
    }
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        className={buttonClass}
        disabled={busy}
        onClick={() => void run()}
      >
        {progress.state === "sending"
          ? start
            ? "Starting…"
            : "Stopping…"
          : progress.state === "following"
            ? "Waiting…"
            : start
              ? "Start"
              : "Stop"}
      </button>
      {progress.state === "timeout" && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Still not settled after 30 s: check again shortly.
        </p>
      )}
      {progress.state === "failed" && (
        <div role="alert" className="text-xs text-red-700 dark:text-red-400">
          <p>{progress.message}</p>
          {progress.refused.length > 0 && (
            <ul className="list-disc pl-4">
              {progress.refused.map((r) => (
                <li key={r.setting}>
                  {r.setting}: {r.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
