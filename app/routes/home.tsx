import { Link } from "react-router";

import { deviceLabel, listDevices } from "../api/client";
import { useLoad } from "../components/load";
import {
  Failure,
  Page,
  RefreshButton,
  SignInPrompt,
  Table,
} from "../components/page";
import { signedIn } from "../auth";
import type { Route } from "./+types/home";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Helios console" },
    {
      name: "description",
      content: "Operate Helios devices and their streams.",
    },
  ];
}

export default function Home() {
  return (
    <Page title="Devices">{signedIn() ? <Devices /> : <SignInPrompt />}</Page>
  );
}

function Devices() {
  const devices = useLoad(listDevices);
  if (devices.state === "loading") {
    return <p className="text-gray-600 dark:text-gray-400">Loading devices…</p>;
  }
  if (devices.state === "failed") {
    return <Failure error={devices.error} />;
  }
  const refresh = (
    <div className="mb-2 flex justify-end">
      <RefreshButton onClick={devices.reload} busy={devices.reloading} />
    </div>
  );
  if ((devices.value?.devices ?? []).length === 0) {
    return (
      <>
        {refresh}
        <p className="text-gray-700 dark:text-gray-300">No devices yet.</p>
      </>
    );
  }
  return (
    <>
      {refresh}
      <Table head={["Device", "Role", "Status", "Connected", "Helios"]}>
        {(devices.value?.devices ?? []).map((device) => (
          <tr key={device.deviceId}>
            <td className="py-2 pr-4">
              <Link
                to={`/devices/${encodeURIComponent(device.deviceId)}`}
                className={
                  "underline decoration-gray-400 underline-offset-2" +
                  (device.name === undefined ? " font-mono" : "")
                }
              >
                {deviceLabel(device)}
              </Link>
              <span className="block font-mono text-xs text-gray-500 dark:text-gray-400">
                {device.deviceId}
              </span>
            </td>
            <td className="py-2 pr-4">{device.role}</td>
            <td className="py-2 pr-4">{device.status}</td>
            <td className="py-2 pr-4">
              {device.connected === undefined
                ? "–"
                : device.connected
                  ? "yes"
                  : "no"}
            </td>
            <td className="py-2 pr-4">{device.heliosVersion ?? "–"}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}
