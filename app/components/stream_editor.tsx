import { useState, type FormEvent } from "react";

import {
  changeFailure,
  listInputs,
  listProfiles,
  refusals,
  setDestination,
  updateStream,
  type Input,
  type RefusedSetting,
  type Source,
  type StreamDescription,
  type UpdateStreamInput,
} from "../api/client";
import { useLoad } from "./load";
import { buttonClass } from "./page";

const fieldClass =
  "rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 " +
  "dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100";
const labelClass =
  "flex flex-col gap-1 text-xs text-gray-600 dark:text-gray-400";

/** What a change came to. */
type Outcome =
  | { readonly state: "idle" }
  | { readonly state: "sending" }
  | { readonly state: "done"; readonly message: string }
  | {
      readonly state: "failed";
      readonly message: string;
      readonly refused: RefusedSetting[];
    };

/** The form's values; empty strings mean "leave unchanged". */
export interface Draft {
  profile: string;
  bitrate: "" | "default" | "override";
  bitrateKbps: string;
  /** `test`, `rtmp:<key>` or `camera:<selector>`. */
  source: string;
  /** A camera source's audio: a device's selector (the camera's own or another), or "" for none. */
  audio: string;
  testSize: string;
  testFps: string;
  ceiling: string;
  record: "" | "on" | "off";
}

const EMPTY: Draft = {
  profile: "",
  bitrate: "",
  bitrateKbps: "",
  source: "",
  audio: "",
  testSize: "",
  testFps: "",
  ceiling: "",
  record: "",
};

/** The UpdateStream input for `draft`, and its summary; an error if a value is bad. */
export function changesOf(draft: Draft): {
  changes: UpdateStreamInput;
  summary: string[];
} {
  const changes: UpdateStreamInput = {};
  const summary: string[] = [];
  if (draft.profile !== "") {
    changes.profile = draft.profile;
    summary.push(`profile → ${draft.profile}`);
  }
  if (draft.bitrate === "default") {
    changes.bitrate = { profileDefault: {} };
    summary.push("bitrate → the profile's own");
  } else if (draft.bitrate === "override") {
    const kbps = Number(draft.bitrateKbps);
    if (!Number.isInteger(kbps) || kbps < 100 || kbps > 100_000) {
      throw new Error(
        "The bitrate must be a whole number of kbps, 100 to 100000.",
      );
    }
    changes.bitrate = { overrideKbps: kbps };
    summary.push(`bitrate → ${kbps} kbps`);
  }
  if (draft.source !== "") {
    changes.source = sourceOf(draft);
    summary.push(`source → ${describeChoice(draft)}`);
  }
  if (draft.ceiling !== "") {
    const percent = Number(draft.ceiling);
    if (!Number.isInteger(percent) || percent < 0 || percent > 400) {
      throw new Error(
        "The source ceiling must be a whole percentage, 0 to 400.",
      );
    }
    changes.sourceCeilingPercent = percent;
    summary.push(`source ceiling → ${percent}%`);
  }
  if (draft.record !== "") {
    changes.record = draft.record === "on";
    summary.push(`recording → ${draft.record}`);
  }
  return { changes, summary };
}

function sourceOf(draft: Draft): Source {
  const [kind, ...rest] = draft.source.split(":");
  const value = rest.join(":");
  if (kind === "rtmp") {
    return { rtmp: { key: value } };
  }
  if (kind === "camera") {
    return draft.audio === ""
      ? { camera: { video: value } }
      : { camera: { video: value, audio: draft.audio } };
  }
  const test: { size?: string; fps?: number } = {};
  if (draft.testSize !== "") {
    if (!/^[0-9]{2,4}x[0-9]{2,4}$/.test(draft.testSize)) {
      throw new Error(
        "The test pattern's size is WIDTHxHEIGHT, for example 1280x720.",
      );
    }
    test.size = draft.testSize;
  }
  if (draft.testFps !== "") {
    const fps = Number(draft.testFps);
    if (!Number.isInteger(fps) || fps < 1 || fps > 120) {
      throw new Error("The test pattern's frame rate is 1 to 120.");
    }
    test.fps = fps;
  }
  return { test };
}

/** The chosen source for the confirmation: a camera's audio is always named, even "no audio". */
function describeChoice(draft: Draft): string {
  if (!draft.source.startsWith("camera:")) {
    return draft.source;
  }
  const video = draft.source.slice("camera:".length);
  if (draft.audio === "") {
    return `${draft.source}, no audio`;
  }
  if (draft.audio === video) {
    return `${draft.source} with its own audio`;
  }
  return `${draft.source} with audio from ${draft.audio}`;
}

/** A camera the source list offers, and whether it has its own audio (undefined: not known). */
export interface CameraChoice {
  readonly selector: string;
  readonly label: string;
  readonly hasAudio: boolean | undefined;
}

/**
 * The cameras to offer: the attached ones (ListInputs), and the stream's current camera when it
 * isn't attached, so its audio can still be set while it's unplugged.
 */
export function cameraChoices(
  inputs: readonly Input[],
  current: Source | undefined,
): CameraChoice[] {
  const cameras: CameraChoice[] = [];
  for (const input of inputs) {
    if ("camera" in input && input.camera.selector) {
      cameras.push({
        selector: input.camera.selector,
        label: `camera ${input.camera.selector}`,
        hasAudio: input.camera.hasAudio,
      });
    }
  }
  if (
    current !== undefined &&
    "camera" in current &&
    !cameras.some((c) => c.selector === current.camera.video)
  ) {
    cameras.push({
      selector: current.camera.video,
      label: `camera ${current.camera.video} (current, not attached)`,
      hasAudio: undefined,
    });
  }
  return cameras;
}

/** The separate audio devices (USB microphones) a camera can pair with. */
export function audioChoices(
  inputs: readonly Input[],
): Array<[string, string]> {
  const devices: Array<[string, string]> = [];
  for (const input of inputs) {
    if ("audio" in input && input.audio.selector) {
      const name = input.audio.product ?? input.audio.selector;
      devices.push([
        input.audio.selector,
        name === input.audio.selector
          ? name
          : `${name} (${input.audio.selector})`,
      ]);
    }
  }
  return devices;
}

/** A destination as it can be shown: scheme, host and port, never its query (passphrase). */
export function destinationLabel(url: string): string {
  const match = /^(srt(?:la)?:\/\/[^/?#]+)/.exec(url.trim());
  return match?.[1] ?? "the new destination";
}

/**
 * Changes one stream's settings (UpdateStream) or its destination
 * (SetStreamDestination). Each asks first, and the device applies a change
 * whole or refuses it whole.
 */
export function StreamEditor({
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
  const profiles = useLoad(() => listProfiles(deviceId), [deviceId]);
  const inputs = useLoad(() => listInputs(deviceId), [deviceId]);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [destination, setDestinationField] = useState("");
  const [settings, setSettings] = useState<Outcome>({ state: "idle" });
  const [sending, setSending] = useState<Outcome>({ state: "idle" });
  const set = (field: keyof Draft) => (value: string) =>
    setDraft((d) => ({ ...d, [field]: value }));
  const live = stream.desired?.state === "live";

  async function apply(event: FormEvent) {
    event.preventDefault();
    let change: ReturnType<typeof changesOf>;
    try {
      change = changesOf(draft);
    } catch (error) {
      setSettings({
        state: "failed",
        message: (error as Error).message,
        refused: [],
      });
      return;
    }
    if (change.summary.length === 0) {
      setSettings({
        state: "failed",
        message: "Nothing to change.",
        refused: [],
      });
      return;
    }
    const warning = live
      ? " A live stream's encoder may restart, a few seconds' gap."
      : "";
    if (
      !confirm(
        `Change ${stream.streamId} on ${deviceId}: ${change.summary.join(", ")}?${warning}`,
      )
    ) {
      return;
    }
    setSettings({ state: "sending" });
    try {
      const result = await updateStream(
        deviceId,
        stream.streamId,
        change.changes,
      );
      if (result.stream) {
        onChange(result.stream);
      }
      setDraft(EMPTY);
      setSettings({ state: "done", message: "Changed." });
    } catch (error) {
      setSettings({
        state: "failed",
        message: changeFailure(error),
        refused: refusals(error),
      });
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const url = destination.trim();
    if (!/^srt(la)?:\/\//.test(url)) {
      setSending({
        state: "failed",
        message: "Use an srt:// or srtla:// URL.",
        refused: [],
      });
      return;
    }
    const warning = live ? " The live stream reconnects there." : "";
    if (
      !confirm(
        `Send ${stream.streamId} on ${deviceId} to ${destinationLabel(url)}?${warning}`,
      )
    ) {
      return;
    }
    setSending({ state: "sending" });
    try {
      const result = await setDestination(deviceId, stream.streamId, url);
      if (result.stream) {
        onChange(result.stream);
      }
      setDestinationField("");
      setSending({
        state: "done",
        message: `Now sending to ${destinationLabel(url)}.`,
      });
    } catch (error) {
      setSending({
        state: "failed",
        message: changeFailure(error),
        refused: refusals(error),
      });
    }
  }

  const profileNames =
    profiles.state === "done" ? profiles.value.profiles.map((p) => p.name) : [];
  const attached = inputs.state === "done" ? inputs.value.inputs : [];
  const sources: Array<[string, string]> = [["test", "test pattern"]];
  for (const input of attached) {
    if ("rtmp" in input && input.rtmp.key) {
      sources.push([`rtmp:${input.rtmp.key}`, `RTMP ${input.rtmp.key}`]);
    }
  }
  const cameras = cameraChoices(
    attached,
    stream.desired?.source ?? stream.reported?.source,
  );
  for (const camera of cameras) {
    sources.push([`camera:${camera.selector}`, camera.label]);
  }
  const camera = draft.source.startsWith("camera:")
    ? cameras.find((c) => `camera:${c.selector}` === draft.source)
    : undefined;
  const microphones = audioChoices(attached);
  /** Choosing a source; a camera starts with its own audio when it has some. */
  const chooseSource = (value: string) => {
    const chosen = cameras.find((c) => `camera:${c.selector}` === value);
    setDraft((d) => ({
      ...d,
      source: value,
      audio: chosen?.hasAudio === true ? chosen.selector : "",
    }));
  };

  return (
    <div className="space-y-4 rounded-md bg-gray-50 p-4 dark:bg-gray-900">
      <form
        onSubmit={(e) => void apply(e)}
        className="space-y-3"
        aria-label="Stream settings"
      >
        <p className="text-xs text-gray-600 dark:text-gray-400">
          Only what you change is sent; the device applies all of it or none.
        </p>
        <div className="flex flex-wrap gap-4">
          <label className={labelClass}>
            Profile
            <select
              aria-label="Profile"
              className={fieldClass}
              value={draft.profile}
              onChange={(e) => set("profile")(e.target.value)}
            >
              <option value="">
                unchanged (
                {stream.reported?.profile ?? stream.desired?.profile ?? "–"})
              </option>
              {profileNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Bitrate
            <select
              aria-label="Bitrate"
              className={fieldClass}
              value={draft.bitrate}
              onChange={(e) => set("bitrate")(e.target.value)}
            >
              <option value="">unchanged</option>
              <option value="default">the profile's own</option>
              <option value="override">set…</option>
            </select>
          </label>
          {draft.bitrate === "override" && (
            <label className={labelClass}>
              kbps
              <input
                aria-label="kbps"
                className={fieldClass}
                inputMode="numeric"
                value={draft.bitrateKbps}
                onChange={(e) => set("bitrateKbps")(e.target.value)}
                placeholder="3000"
              />
            </label>
          )}
          <label className={labelClass}>
            Source
            <select
              aria-label="Source"
              className={fieldClass}
              value={draft.source}
              onChange={(e) => chooseSource(e.target.value)}
            >
              <option value="">unchanged</option>
              {sources.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {camera !== undefined && (
            <label className={labelClass}>
              Audio
              <select
                aria-label="Audio"
                className={fieldClass}
                value={draft.audio}
                onChange={(e) => set("audio")(e.target.value)}
              >
                <option value="">none</option>
                {camera.hasAudio !== false && (
                  <option value={camera.selector}>
                    {camera.hasAudio === true
                      ? "the camera's own"
                      : "the camera's own (if it has one)"}
                  </option>
                )}
                {microphones.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {draft.source === "test" && (
            <>
              <label className={labelClass}>
                Size
                <input
                  aria-label="Size"
                  className={fieldClass}
                  value={draft.testSize}
                  onChange={(e) => set("testSize")(e.target.value)}
                  placeholder="1280x720"
                />
              </label>
              <label className={labelClass}>
                fps
                <input
                  aria-label="fps"
                  className={fieldClass}
                  inputMode="numeric"
                  value={draft.testFps}
                  onChange={(e) => set("testFps")(e.target.value)}
                  placeholder="30"
                />
              </label>
            </>
          )}
          <label className={labelClass}>
            Source ceiling %
            <input
              aria-label="Source ceiling %"
              className={fieldClass}
              inputMode="numeric"
              value={draft.ceiling}
              onChange={(e) => set("ceiling")(e.target.value)}
              placeholder="unchanged"
            />
          </label>
          <label className={labelClass}>
            Recording
            <select
              aria-label="Recording"
              className={fieldClass}
              value={draft.record}
              onChange={(e) => set("record")(e.target.value)}
            >
              <option value="">unchanged</option>
              <option value="on">on</option>
              <option value="off">off</option>
            </select>
          </label>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className={buttonClass}
            disabled={settings.state === "sending"}
          >
            {settings.state === "sending" ? "Changing…" : "Apply"}
          </button>
          <OutcomeText outcome={settings} />
        </div>
      </form>

      <form
        onSubmit={(e) => void send(e)}
        className="space-y-2"
        aria-label="Destination"
      >
        <label className={labelClass}>
          New destination (srt:// or srtla://; the current one isn't shown,
          since it can hold a passphrase)
          <input
            className={`${fieldClass} w-full font-mono`}
            aria-label="New destination"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={destination}
            onChange={(e) => setDestinationField(e.target.value)}
            placeholder="srt://host:port?streamid=…"
          />
        </label>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className={buttonClass}
            disabled={sending.state === "sending" || destination === ""}
          >
            {sending.state === "sending" ? "Sending…" : "Set destination"}
          </button>
          <OutcomeText outcome={sending} />
        </div>
      </form>
    </div>
  );
}

function OutcomeText({ outcome }: { outcome: Outcome }) {
  if (outcome.state === "done") {
    return (
      <p className="text-xs text-green-700 dark:text-green-400">
        {outcome.message}
      </p>
    );
  }
  if (outcome.state !== "failed") {
    return null;
  }
  return (
    <div role="alert" className="text-xs text-red-700 dark:text-red-400">
      <p>{outcome.message}</p>
      {outcome.refused.length > 0 && (
        <ul className="list-disc pl-4">
          {outcome.refused.map((r) => (
            <li key={r.setting}>
              {r.setting}: {r.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
