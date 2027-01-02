import { useState, type FormEvent } from "react";

import {
  changeFailure,
  deleteHotspot,
  listHotspots,
  listUplinks,
  setHotspot,
  type Hotspot,
  type HotspotVendor,
  type Uplink,
} from "../api/client";
import { useLoad } from "./load";
import { buttonClass, Failure, RefreshButton, Table } from "./page";

const fieldClass =
  "rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 " +
  "dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100";
const labelClass =
  "flex flex-col gap-1 text-xs text-gray-600 dark:text-gray-400";

const VENDORS: readonly HotspotVendor[] = ["netgear", "fujisoft", "glinet"];

/** The fields of the add form. `port` and `host` stay as typed (text). */
type Draft = {
  name: string;
  vendor: HotspotVendor;
  interface: string;
  host: string;
  port: string;
  username: string;
  secret: string;
};

const EMPTY_DRAFT: Draft = {
  name: "",
  vendor: "netgear",
  interface: "",
  host: "",
  port: "",
  username: "",
  secret: "",
};

/** Why `draft` can't be sent, if it can't (mirrors the device's own checks). */
export function hotspotProblem(draft: Draft): string | undefined {
  const name = new TextEncoder().encode(draft.name).length;
  if (name < 1 || name > 64 || /[\u0000-\u001f\u007f]/.test(draft.name)) {
    return "The name is 1 to 64 characters, with no control characters.";
  }
  if (
    draft.interface.length < 1 ||
    draft.interface.length > 15 ||
    /[\s/]/.test(draft.interface)
  ) {
    return "The interface is 1 to 15 characters, with no spaces or slashes.";
  }
  if (
    draft.host !== "" &&
    (draft.host.length > 253 || /[\s/]/.test(draft.host))
  ) {
    return "The management address is up to 253 characters, with no spaces or slashes.";
  }
  if (draft.port !== "") {
    const port = Number(draft.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return "The port is a whole number from 1 to 65535.";
    }
  }
  if (new TextEncoder().encode(draft.secret).length > 1024) {
    return "The password is at most 1024 bytes.";
  }
  return undefined;
}

type Outcome =
  | { readonly state: "idle" }
  | { readonly state: "sending" }
  | { readonly state: "done"; readonly message: string }
  | { readonly state: "failed"; readonly message: string };

/**
 * The device's mobile hotspots (ListHotspots), and adding or removing one
 * (SetHotspot, DeleteHotspot). Passwords are never shown; the cloud seals a
 * new one to the device's key before sending it. The interfaces and their
 * IPv4 addresses (GetDeviceUplinks) are shown so an operator can tell which
 * interface reaches a hotspot and, usually, leave the address to auto-detect.
 */
export function Hotspots({
  deviceId,
  confirm = (message) => window.confirm(message),
}: {
  deviceId: string;
  confirm?: (message: string) => boolean;
}) {
  const hotspots = useLoad(() => listHotspots(deviceId), [deviceId]);
  const uplinks = useLoad(() => listUplinks(deviceId), [deviceId]);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [adding, setAdding] = useState<Outcome>({ state: "idle" });
  const [removing, setRemoving] = useState<Record<string, Outcome>>({});
  const field =
    (key: keyof Draft) =>
    (value: string): void =>
      setDraft((d) => ({ ...d, [key]: value }));

  async function add(event: FormEvent) {
    event.preventDefault();
    const problem = hotspotProblem(draft);
    if (problem !== undefined) {
      setAdding({ state: "failed", message: problem });
      return;
    }
    const open =
      draft.secret === ""
        ? " with no management password (it doesn't need one)"
        : "";
    if (
      !confirm(
        `Add the hotspot "${draft.name}" to ${deviceId}${open}? It replaces a hotspot of the same name.`,
      )
    ) {
      return;
    }
    setAdding({ state: "sending" });
    try {
      await setHotspot(deviceId, {
        name: draft.name,
        vendor: draft.vendor,
        interface: draft.interface,
        ...(draft.host === "" ? {} : { host: draft.host }),
        ...(draft.port === "" ? {} : { port: Number(draft.port) }),
        ...(draft.secret === ""
          ? {}
          : {
              credential: {
                ...(draft.username === "" ? {} : { username: draft.username }),
                secret: draft.secret,
              },
            }),
      });
      setDraft(EMPTY_DRAFT);
      setAdding({ state: "done", message: `Added "${draft.name}".` });
      hotspots.reload();
    } catch (error) {
      setAdding({ state: "failed", message: changeFailure(error) });
    }
  }

  async function remove(hotspot: Hotspot) {
    if (
      !confirm(
        `Remove the hotspot "${hotspot.name}" from ${deviceId}? The device stops reading its signal.`,
      )
    ) {
      return;
    }
    setRemoving((r) => ({ ...r, [hotspot.name]: { state: "sending" } }));
    try {
      const result = await deleteHotspot(deviceId, hotspot.name);
      setRemoving((r) => ({
        ...r,
        [hotspot.name]: {
          state: "done",
          message: result.removed ? "Removed." : "The device didn't have it.",
        },
      }));
      hotspots.reload();
    } catch (error) {
      setRemoving((r) => ({
        ...r,
        [hotspot.name]: { state: "failed", message: changeFailure(error) },
      }));
    }
  }

  const interfaces = uplinks.state === "done" ? (uplinks.value?.uplinks ?? []) : [];

  return (
    <section className="mt-8 space-y-3" aria-label="Mobile hotspots">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium text-gray-900 dark:text-gray-100">
          Mobile hotspots
        </h2>
        {hotspots.state !== "loading" && (
          <RefreshButton onClick={hotspots.reload} busy={hotspots.reloading} />
        )}
      </div>
      {hotspots.state === "loading" && (
        <p className="text-gray-600 dark:text-gray-400">Loading hotspots…</p>
      )}
      {hotspots.state === "failed" && <Failure error={hotspots.error} />}
      {hotspots.state === "done" &&
        ((hotspots.value?.hotspots ?? []).length === 0 ? (
          <p className="text-gray-700 dark:text-gray-300">
            The device has no mobile hotspots set.
          </p>
        ) : (
          <Table
            head={[
              "Hotspot",
              "Vendor",
              "Interface",
              "Operator",
              "Signal",
              "Password",
              "",
            ]}
          >
            {(hotspots.value?.hotspots ?? []).map((hotspot) => {
              const outcome = removing[hotspot.name] ?? { state: "idle" };
              return (
                <tr key={hotspot.name}>
                  <td className="py-2 pr-4">{hotspot.name}</td>
                  <td className="py-2 pr-4">{hotspot.vendor}</td>
                  <td className="py-2 pr-4 font-mono text-xs">
                    {hotspot.interface}
                    {hotspot.address ? ` (${hotspot.address})` : ""}
                  </td>
                  <td className="py-2 pr-4">
                    {hotspot.operator ?? "–"}
                    {hotspot.technology ? ` · ${hotspot.technology}` : ""}
                  </td>
                  <td className="py-2 pr-4">
                    <Signal hotspot={hotspot} />
                  </td>
                  <td className="py-2 pr-4">
                    {hotspot.security === "password" ? "kept (hidden)" : "–"}
                  </td>
                  <td className="py-2 pr-4">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={outcome.state === "sending"}
                      onClick={() => void remove(hotspot)}
                    >
                      {outcome.state === "sending" ? "Removing…" : "Remove"}
                    </button>
                    <OutcomeText outcome={outcome} />
                  </td>
                </tr>
              );
            })}
          </Table>
        ))}

      <form
        onSubmit={(e) => void add(e)}
        className="flex flex-wrap items-end gap-4"
        aria-label="Add a mobile hotspot"
      >
        <label className={labelClass}>
          Name
          <input
            aria-label="Name"
            className={fieldClass}
            value={draft.name}
            onChange={(e) => field("name")(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className={labelClass}>
          Vendor
          <select
            aria-label="Vendor"
            className={fieldClass}
            value={draft.vendor}
            onChange={(e) => field("vendor")(e.target.value)}
          >
            {VENDORS.map((vendor) => (
              <option key={vendor} value={vendor}>
                {vendor}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Interface
          <input
            aria-label="Interface"
            className={fieldClass}
            list="hotspot-interfaces"
            value={draft.interface}
            onChange={(e) => field("interface")(e.target.value)}
            autoComplete="off"
          />
          <datalist id="hotspot-interfaces">
            {interfaces.map((uplink) => (
              <option key={uplink.interface} value={uplink.interface} />
            ))}
          </datalist>
        </label>
        <label className={labelClass}>
          Management address (optional)
          <input
            aria-label="Management address"
            className={fieldClass}
            placeholder="auto (the interface gateway)"
            value={draft.host}
            onChange={(e) => field("host")(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className={labelClass}>
          Port (optional)
          <input
            aria-label="Port"
            className={`${fieldClass} w-20`}
            inputMode="numeric"
            placeholder="80"
            value={draft.port}
            onChange={(e) => field("port")(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className={labelClass}>
          Management user (optional)
          <input
            aria-label="Management user"
            className={fieldClass}
            value={draft.username}
            onChange={(e) => field("username")(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className={labelClass}>
          Password (empty if none needed)
          <input
            aria-label="Password"
            className={fieldClass}
            type="password"
            autoComplete="off"
            value={draft.secret}
            onChange={(e) => field("secret")(e.target.value)}
          />
        </label>
        <button
          type="submit"
          className={buttonClass}
          disabled={
            adding.state === "sending" ||
            draft.name === "" ||
            draft.interface === ""
          }
        >
          {adding.state === "sending" ? "Adding…" : "Add hotspot"}
        </button>
        <OutcomeText outcome={adding} />
      </form>
      <InterfaceHint uplinks={interfaces} />
    </section>
  );
}

/** A hotspot's signal as one phrase: its read error, or the primary RSRP. */
function Signal({ hotspot }: { hotspot: Hotspot }) {
  if (hotspot.error !== undefined) {
    return (
      <span className="text-xs text-red-700 dark:text-red-400">
        error: {hotspot.error}
      </span>
    );
  }
  const rsrp = hotspot.nr5g?.rsrpDbm ?? hotspot.lte?.rsrpDbm;
  if (rsrp === undefined) {
    return <span>–</span>;
  }
  return (
    <span>
      {rsrp} dBm{hotspot.roaming ? " (roaming)" : ""}
    </span>
  );
}

/** The interfaces and their IPv4 addresses, to help pick one and its address. */
function InterfaceHint({ uplinks }: { uplinks: Uplink[] }) {
  const withIp = uplinks.filter((uplink) => uplink.ipv4.length > 0);
  if (withIp.length === 0) {
    return null;
  }
  return (
    <p className="text-xs text-gray-500 dark:text-gray-500">
      Interfaces:{" "}
      {withIp
        .map((uplink) => `${uplink.interface} ${uplink.ipv4.join(", ")}`)
        .join("; ")}
      . The hotspot's management address is usually the interface's gateway, so
      leave it blank to auto-detect.
    </p>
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
  if (outcome.state === "failed") {
    return (
      <p role="alert" className="text-xs text-red-700 dark:text-red-400">
        {outcome.message}
      </p>
    );
  }
  return null;
}
