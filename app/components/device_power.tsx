import { useState } from "react";

import {
  ApiError,
  changeFailure,
  deviceLabel,
  powerDevice,
  powerRefusal,
  type DevicePowerAction,
  type DeviceSummary,
} from "../api/client";
import { buttonClass } from "./page";

type Progress =
  | { readonly state: "idle" }
  | { readonly state: "sending"; readonly action: DevicePowerAction }
  | {
      readonly state: "accepted";
      readonly action: DevicePowerAction;
      readonly at: string;
    }
  | {
      readonly state: "refused";
      readonly action: DevicePowerAction;
      readonly liveStreams: string[];
    }
  | { readonly state: "failed"; readonly message: string };

/** What each action is called, as a button and in a sentence. */
const WORDS: Record<
  DevicePowerAction,
  { button: string; doing: string; verb: string }
> = {
  reboot: { button: "Restart", doing: "Restarting…", verb: "Restart" },
  poweroff: { button: "Power off", doing: "Powering off…", verb: "Power off" },
};

/**
 * Restart and Power off for a device (RebootDevice, PowerOffDevice). Each asks
 * first, naming the device. While streams are live the device refuses; the
 * console then lists them and offers Force, which asks again.
 */
export function DevicePower({
  device,
  confirm = (message) => window.confirm(message),
}: {
  device: DeviceSummary;
  confirm?: (message: string) => boolean;
}) {
  const [progress, setProgress] = useState<Progress>({ state: "idle" });
  const label = deviceLabel(device);
  const busy = progress.state === "sending";

  function question(action: DevicePowerAction, live: string[]): string {
    const forced =
      live.length > 0 ? ` Live streams go off air: ${live.join(", ")}.` : "";
    return action === "reboot"
      ? `Restart ${label} (${device.deviceId})?${forced} It's back in a couple of minutes.`
      : `Power off ${label} (${device.deviceId})?${forced} It stays off until someone turns it on by hand.`;
  }

  async function run(action: DevicePowerAction, force: boolean) {
    const live = progress.state === "refused" ? progress.liveStreams : [];
    const asked = force
      ? `${WORDS[action].verb} anyway? ${question(action, live)}`
      : question(action, []);
    if (!confirm(asked)) {
      return;
    }
    setProgress({ state: "sending", action });
    try {
      const change = await powerDevice(device.deviceId, action, force);
      setProgress({ state: "accepted", action: change.action, at: change.at });
    } catch (error) {
      const refusal = powerRefusal(error);
      if (refusal?.reason === "streams_live") {
        setProgress({
          state: "refused",
          action,
          liveStreams: refusal.liveStreams,
        });
      } else if (
        error instanceof ApiError &&
        error.type === "DeviceUnreachable"
      ) {
        setProgress({
          state: "failed",
          message:
            "The device didn't answer in time. It may still go down: wait to see whether it disconnects before trying again.",
        });
      } else {
        setProgress({ state: "failed", message: changeFailure(error) });
      }
    }
  }

  return (
    <section className="mt-8">
      <h2 className="mb-2 text-lg font-medium text-gray-900 dark:text-gray-100">
        Power
      </h2>
      <div className="flex gap-2">
        {(["reboot", "poweroff"] as const).map((action) => (
          <button
            key={action}
            type="button"
            className={buttonClass}
            disabled={busy}
            onClick={() => void run(action, false)}
          >
            {progress.state === "sending" && progress.action === action
              ? WORDS[action].doing
              : WORDS[action].button}
          </button>
        ))}
      </div>
      {progress.state === "accepted" && (
        <p
          role="status"
          className="mt-2 text-sm text-gray-700 dark:text-gray-300"
        >
          {progress.action === "reboot"
            ? `${label} restarts at ${new Date(progress.at).toLocaleTimeString()} and reconnects when it's back.`
            : `${label} powers off at ${new Date(progress.at).toLocaleTimeString()}. Someone has to turn it on again by hand.`}
        </p>
      )}
      {progress.state === "refused" && (
        <div
          role="alert"
          className="mt-2 space-y-2 text-sm text-amber-800 dark:text-amber-300"
        >
          <p>{label} refused and changed nothing: these streams are live.</p>
          <ul className="list-disc pl-5 font-mono">
            {progress.liveStreams.map((stream) => (
              <li key={stream}>{stream}</li>
            ))}
          </ul>
          <button
            type="button"
            className={buttonClass}
            onClick={() => void run(progress.action, true)}
          >
            Force: {WORDS[progress.action].verb.toLowerCase()} anyway
          </button>
        </div>
      )}
      {progress.state === "failed" && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
          {progress.message}
        </p>
      )}
    </section>
  );
}
