import { useState, type FormEvent } from "react";

import {
  changeFailure,
  deleteDeviceName,
  setDeviceName,
  type DeviceSummary,
} from "../api/client";
import { buttonClass } from "./page";

const fieldClass =
  "rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 " +
  "dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100";

/** The contract's DeviceName: no control characters, no spaces at either end. */
const NAME = /^[^\x00-\x1F\x7F\s]([^\x00-\x1F\x7F]*[^\x00-\x1F\x7F\s])?$/u;

/** Why `name` can't be a device's name, if it can't. */
export function nameProblem(name: string): string | undefined {
  const length = [...name].length;
  if (length < 1 || length > 64) {
    return "A name is 1 to 64 characters.";
  }
  if (!NAME.test(name)) {
    return "A name can't start or end with a space, or hold tabs or line breaks.";
  }
  return undefined;
}

type Outcome =
  | { readonly state: "idle" }
  | { readonly state: "sending" }
  | { readonly state: "done"; readonly message: string }
  | { readonly state: "failed"; readonly message: string };

/**
 * Renaming a device (SetDeviceName) or removing its name (DeleteDeviceName).
 * A name is a label for people in the device's record: two devices may share
 * one, and the device itself doesn't change.
 */
export function DeviceNameEditor({
  device,
  onChange,
  confirm = (message) => window.confirm(message),
}: {
  device: DeviceSummary;
  onChange: (device: DeviceSummary) => void;
  confirm?: (message: string) => boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(device.name ?? "");
  const [outcome, setOutcome] = useState<Outcome>({ state: "idle" });

  async function save(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    const problem = nameProblem(trimmed);
    if (problem !== undefined) {
      setOutcome({ state: "failed", message: problem });
      return;
    }
    setOutcome({ state: "sending" });
    try {
      const { device: renamed } = await setDeviceName(device.deviceId, trimmed);
      onChange(renamed);
      setEditing(false);
      setOutcome({ state: "done", message: `Named "${trimmed}".` });
    } catch (error) {
      setOutcome({ state: "failed", message: changeFailure(error) });
    }
  }

  async function remove() {
    if (
      !confirm(
        `Remove the name "${device.name}"? The console shows ${device.thingName} instead.`,
      )
    ) {
      return;
    }
    setOutcome({ state: "sending" });
    try {
      const { device: renamed } = await deleteDeviceName(device.deviceId);
      onChange(renamed);
      setName("");
      setEditing(false);
      setOutcome({ state: "done", message: "Name removed." });
    } catch (error) {
      setOutcome({ state: "failed", message: changeFailure(error) });
    }
  }

  const sending = outcome.state === "sending";
  return (
    <div className="mb-6 space-y-2 text-sm">
      <p className="text-gray-600 dark:text-gray-400">
        <span className="font-mono">{device.deviceId}</span> ·{" "}
        <span className="font-mono">{device.thingName}</span>
      </p>
      {editing ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => void save(event)}
        >
          <label className="flex flex-col gap-1 text-xs text-gray-600 dark:text-gray-400">
            Name
            <input
              className={fieldClass}
              value={name}
              maxLength={64}
              autoFocus
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button type="submit" className={buttonClass} disabled={sending}>
            {sending ? "Saving…" : "Save"}
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={sending}
            onClick={() => {
              setEditing(false);
              setName(device.name ?? "");
              setOutcome({ state: "idle" });
            }}
          >
            Cancel
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={buttonClass}
            disabled={sending}
            onClick={() => {
              setEditing(true);
              setOutcome({ state: "idle" });
            }}
          >
            {device.name === undefined ? "Name this device" : "Rename"}
          </button>
          {device.name !== undefined && (
            <button
              type="button"
              className={buttonClass}
              disabled={sending}
              onClick={() => void remove()}
            >
              Remove name
            </button>
          )}
        </div>
      )}
      {outcome.state === "done" && (
        <p role="status" className="text-gray-700 dark:text-gray-300">
          {outcome.message}
        </p>
      )}
      {outcome.state === "failed" && (
        <p role="alert" className="text-red-700 dark:text-red-400">
          {outcome.message}
        </p>
      )}
    </div>
  );
}
