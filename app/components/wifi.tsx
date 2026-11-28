import { useState, type FormEvent } from "react";

import {
  changeFailure,
  deleteWifi,
  listWifi,
  setWifi,
  type WifiNetwork,
} from "../api/client";
import { useLoad } from "./load";
import { buttonClass, Failure, RefreshButton, Table } from "./page";

const fieldClass =
  "rounded-md border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 " +
  "dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100";
const labelClass =
  "flex flex-col gap-1 text-xs text-gray-600 dark:text-gray-400";

/** Why `ssid` and `passphrase` can't be sent, if they can't. */
export function wifiProblem(
  ssid: string,
  passphrase: string,
): string | undefined {
  const bytes = new TextEncoder().encode(ssid).length;
  if (bytes < 1 || bytes > 32) {
    return "The network name is 1 to 32 bytes.";
  }
  if (
    passphrase !== "" &&
    !/^([ -~]{8,63}|[0-9A-Fa-f]{64})$/.test(passphrase)
  ) {
    return "The passphrase is 8 to 63 printable ASCII characters, or 64 hex digits.";
  }
  return undefined;
}

type Outcome =
  | { readonly state: "idle" }
  | { readonly state: "sending" }
  | { readonly state: "done"; readonly message: string }
  | { readonly state: "failed"; readonly message: string };

/**
 * The device's Wi-Fi networks (ListWifiNetworks), and adding or removing one
 * (SetWifiNetwork, DeleteWifiNetwork). Passphrases are never shown; the cloud
 * seals a new one to the device's key before sending it.
 */
export function Wifi({
  deviceId,
  confirm = (message) => window.confirm(message),
}: {
  deviceId: string;
  confirm?: (message: string) => boolean;
}) {
  const networks = useLoad(() => listWifi(deviceId), [deviceId]);
  const [ssid, setSsid] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [hidden, setHidden] = useState(false);
  const [adding, setAdding] = useState<Outcome>({ state: "idle" });
  const [removing, setRemoving] = useState<Record<string, Outcome>>({});

  async function add(event: FormEvent) {
    event.preventDefault();
    const problem = wifiProblem(ssid, passphrase);
    if (problem !== undefined) {
      setAdding({ state: "failed", message: problem });
      return;
    }
    const open = passphrase === "" ? " as an open network (no passphrase)" : "";
    if (
      !confirm(
        `Add the Wi-Fi network "${ssid}" to ${deviceId}${open}? It replaces a network of the same name.`,
      )
    ) {
      return;
    }
    setAdding({ state: "sending" });
    try {
      await setWifi(deviceId, {
        ssid,
        hidden,
        ...(passphrase === "" ? {} : { passphrase }),
      });
      setSsid("");
      setPassphrase("");
      setHidden(false);
      setAdding({ state: "done", message: `Added "${ssid}".` });
      networks.reload();
    } catch (error) {
      setAdding({ state: "failed", message: changeFailure(error) });
    }
  }

  async function remove(network: WifiNetwork) {
    if (
      !confirm(
        `Remove the Wi-Fi network "${network.ssid}" from ${deviceId}? If it's on that network now, it drops off it.`,
      )
    ) {
      return;
    }
    setRemoving((r) => ({ ...r, [network.ssid]: { state: "sending" } }));
    try {
      const result = await deleteWifi(deviceId, network.ssid);
      setRemoving((r) => ({
        ...r,
        [network.ssid]: {
          state: "done",
          message: result.removed ? "Removed." : "The device didn't have it.",
        },
      }));
      networks.reload();
    } catch (error) {
      setRemoving((r) => ({
        ...r,
        [network.ssid]: { state: "failed", message: changeFailure(error) },
      }));
    }
  }

  return (
    <section className="mt-8 space-y-3" aria-label="Wi-Fi">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium text-gray-900 dark:text-gray-100">
          Wi-Fi networks
        </h2>
        {networks.state !== "loading" && (
          <RefreshButton onClick={networks.reload} busy={networks.reloading} />
        )}
      </div>
      {networks.state === "loading" && (
        <p className="text-gray-600 dark:text-gray-400">Loading networks…</p>
      )}
      {networks.state === "failed" && <Failure error={networks.error} />}
      {networks.state === "done" &&
        ((networks.value?.networks ?? []).length === 0 ? (
          <p className="text-gray-700 dark:text-gray-300">
            The device has no Wi-Fi networks set.
          </p>
        ) : (
          <Table head={["Network", "Security", "Hidden", "Passphrase", ""]}>
            {(networks.value?.networks ?? []).map((network) => {
              const outcome = removing[network.ssid] ?? { state: "idle" };
              return (
                <tr key={network.ssid}>
                  <td className="py-2 pr-4">{network.ssid}</td>
                  <td className="py-2 pr-4">{network.security}</td>
                  <td className="py-2 pr-4">{network.hidden ? "yes" : "no"}</td>
                  <td className="py-2 pr-4">
                    {network.security === "open"
                      ? "–"
                      : network.passphrase === undefined
                        ? "not kept"
                        : "kept (hidden)"}
                  </td>
                  <td className="py-2 pr-4">
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={outcome.state === "sending"}
                      onClick={() => void remove(network)}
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
        aria-label="Add a Wi-Fi network"
      >
        <label className={labelClass}>
          Network name
          <input
            aria-label="Network name"
            className={fieldClass}
            value={ssid}
            onChange={(e) => setSsid(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label className={labelClass}>
          Passphrase (empty for an open network)
          <input
            aria-label="Passphrase"
            className={fieldClass}
            type="password"
            autoComplete="off"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
          <input
            aria-label="Hidden network"
            type="checkbox"
            checked={hidden}
            onChange={(e) => setHidden(e.target.checked)}
          />
          Hidden (doesn't broadcast its name)
        </label>
        <button
          type="submit"
          className={buttonClass}
          disabled={adding.state === "sending" || ssid === ""}
        >
          {adding.state === "sending" ? "Adding…" : "Add network"}
        </button>
        <OutcomeText outcome={adding} />
      </form>
    </section>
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
