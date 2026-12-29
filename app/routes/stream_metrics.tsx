import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";

import {
  ApiError,
  deviceLabel,
  getAllStreamMetrics,
  getDevice,
  getStreamMetrics,
  listStreamSessions,
  type DeviceSummary,
  type MetricsStep,
  type MetricsWindow,
  type StreamSession,
  type WindowLink,
} from "../api/client";
import { ago } from "../components/location";
import {
  buttonClass,
  Failure,
  Page,
  RefreshButton,
  Table,
} from "../components/page";
import {
  type Band,
  type Colour,
  type Column,
  type Gap,
  type Line,
  format,
  TimeChart,
} from "../components/time_chart";
import type { Route } from "./+types/stream_metrics";

export function meta({ params }: Route.MetaArgs) {
  return [{ title: `${params.streamId} metrics · Helios console` }];
}

/** How often a live session is asked for new windows. */
const POLL_MS = 10_000;
/** The most points a chart should have; the step is chosen to stay under it. */
const MAX_POINTS = 500;
/** A session with no window for this long, and no final one, isn't live. */
const STALE_MS = 10 * 60_000;

const STEPS: readonly { step: MetricsStep; ms: number }[] = [
  { step: "10s", ms: 10_000 },
  { step: "1m", ms: 60_000 },
  { step: "5m", ms: 300_000 },
];

export default function StreamMetrics({ params }: Route.ComponentProps) {
  const { deviceId, streamId } = params;
  const [search] = useSearchParams();
  const sessionId = search.get("session") ?? undefined;
  const metrics = useMetrics(deviceId, streamId, sessionId);
  const device = metrics.device;
  const title = `${streamId} metrics`;
  useEffect(() => {
    document.title = `${title} · Helios console`;
  }, [title]);
  return (
    <Page title={title}>
      <p className="mb-4 text-sm">
        <Link
          to={`/devices/${encodeURIComponent(deviceId)}`}
          className="text-sky-700 hover:underline dark:text-sky-400"
        >
          ← {device === undefined ? deviceId : deviceLabel(device)}
        </Link>
      </p>
      {metrics.state === "loading" && (
        <p className="text-gray-600 dark:text-gray-400">Loading metrics…</p>
      )}
      {metrics.state === "failed" && <Failure error={metrics.error} />}
      {metrics.state === "none" && (
        <p className="text-gray-700 dark:text-gray-300">
          {sessionId === undefined
            ? "No metrics for this stream: it hasn't been live in the last 28 days, or its device's Helios doesn't send them yet."
            : "There's no such session for this stream: its summary may have expired (28 days)."}
        </p>
      )}
      {metrics.state === "done" && (
        <Session
          session={metrics.session}
          windows={metrics.windows}
          stepMs={metrics.stepMs}
          live={metrics.live}
          device={device}
          refresh={
            <RefreshButton onClick={metrics.reload} busy={metrics.reloading} />
          }
        />
      )}
      <Sessions
        deviceId={deviceId}
        streamId={streamId}
        current={
          metrics.state === "done" ? metrics.session.sessionId : sessionId
        }
      />
    </Page>
  );
}

type Metrics =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly error: Error }
  | { readonly state: "none" }
  | {
      readonly state: "done";
      readonly session: StreamSession;
      /** In order; with a step, buckets, then the windows polled since. */
      readonly windows: readonly MetricsWindow[];
      /** The bucket length asked for, or 0 for windows as sent. */
      readonly stepMs: number;
      readonly live: boolean;
    };

/**
 * Loads a session (the latest when `sessionId` is absent) with its windows,
 * and, while it's live, the device is online and the tab is visible, asks for
 * the windows after the last one every 10 s.
 */
function useMetrics(
  deviceId: string,
  streamId: string,
  sessionId: string | undefined,
): Metrics & {
  readonly device?: DeviceSummary;
  readonly reload: () => void;
  readonly reloading: boolean;
} {
  const [metrics, setMetrics] = useState<Metrics>({ state: "loading" });
  const [device, setDevice] = useState<DeviceSummary>();
  const [round, setRound] = useState(0);
  const [reloading, setReloading] = useState(false);
  const visible = useVisible();
  // The `seq` the next poll asks for windows after.
  const cursor = useRef(-1);

  useEffect(() => {
    let current = true;
    if (round === 0) {
      setMetrics({ state: "loading" });
    }
    loadSession(deviceId, streamId, sessionId)
      .then(
        ({ device, metrics, after }) => {
          if (!current) return;
          setDevice(device);
          setMetrics(metrics);
          cursor.current = after;
        },
        (error: unknown) => {
          if (!current) return;
          if (
            error instanceof ApiError &&
            error.type === "StreamSessionNotFound"
          ) {
            setMetrics({ state: "none" });
            return;
          }
          setMetrics({
            state: "failed",
            error: error instanceof Error ? error : new Error(String(error)),
          });
        },
      )
      .finally(() => current && setReloading(false));
    return () => {
      current = false;
    };
  }, [deviceId, streamId, sessionId, round]);

  const live = metrics.state === "done" && metrics.live;
  const shownId = metrics.state === "done" ? metrics.session.sessionId : "";
  const poll = useCallback(async () => {
    const [{ device }, page] = await Promise.all([
      getDevice(deviceId),
      getAllStreamMetrics(deviceId, streamId, {
        sessionId: shownId,
        afterSeq: cursor.current < 0 ? undefined : cursor.current,
      }),
    ]);
    setDevice(device);
    const last = page.windows.at(-1);
    if (last !== undefined) {
      cursor.current = last.seq;
    }
    setMetrics((before) => {
      if (before.state !== "done" || before.session.sessionId !== shownId) {
        return before;
      }
      return {
        ...before,
        session: page.session,
        windows: [...before.windows, ...page.windows],
        live: isLive(page.session, device),
      };
    });
  }, [deviceId, streamId, shownId]);

  // Set while the tab is hidden: back, it catches up at once.
  const wasHidden = useRef(false);
  useEffect(() => {
    if (!visible) {
      wasHidden.current = true;
    }
    if (!live || !visible) {
      return;
    }
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      poll()
        .catch(() => {
          // A failed poll is tried again on the next tick; Refresh shows the error.
        })
        .finally(() => {
          if (!stopped) timer = setTimeout(tick, POLL_MS);
        });
    };
    timer = setTimeout(tick, wasHidden.current ? 0 : POLL_MS);
    wasHidden.current = false;
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [live, visible, poll]);

  // Polled windows past what a chart should hold: load again with a coarser step.
  const total = metrics.state === "done" ? metrics.windows.length : 0;
  useEffect(() => {
    if (total > MAX_POINTS * 1.2) {
      setRound((n) => n + 1);
    }
  }, [total]);

  return {
    ...metrics,
    device,
    reloading,
    reload: () => {
      setReloading(true);
      setRound((n) => n + 1);
    },
  };
}

/** Whether the tab is visible. */
function useVisible(): boolean {
  const [visible, setVisible] = useState(
    () => document.visibilityState === "visible",
  );
  useEffect(() => {
    const change = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  return visible;
}

/**
 * The device, the session's summary and its windows, with the step that keeps
 * a chart under {@link MAX_POINTS}, and the `seq` to poll after.
 */
async function loadSession(
  deviceId: string,
  streamId: string,
  sessionId: string | undefined,
): Promise<{
  device: DeviceSummary;
  metrics: Metrics & { state: "done" };
  after: number;
}> {
  const [{ device }, { session }] = await Promise.all([
    getDevice(deviceId),
    getStreamMetrics(deviceId, streamId, { sessionId }),
  ]);
  const live = isLive(session, device);
  if (!session.windowsAvailable) {
    return {
      device,
      metrics: { state: "done", session, windows: [], stepMs: 0, live: false },
      after: -1,
    };
  }
  const length =
    Date.parse(session.lastWindowAt) - Date.parse(session.startedAt);
  const chosen =
    STEPS.find(({ ms }) => length / ms <= MAX_POINTS) ??
    STEPS[STEPS.length - 1];
  // Ten-second steps are the windows as sent: no need to merge.
  const step = chosen.ms === STEPS[0].ms ? undefined : chosen.step;
  const page = await getAllStreamMetrics(deviceId, streamId, {
    sessionId: session.sessionId,
    step,
  });
  let windows = page.windows;
  let after = windows.at(-1)?.seq ?? -1;
  if (step !== undefined && live && windows.length > 0) {
    // The last bucket is still filling: drop it, and the polls fetch its
    // windows as sent.
    after = windows[windows.length - 1].seq - 1;
    windows = windows.slice(0, -1);
  }
  return {
    device,
    metrics: {
      state: "done",
      session: page.session,
      windows,
      stepMs: step === undefined ? 0 : chosen.ms,
      live: isLive(page.session, device),
    },
    after,
  };
}

/** A session is live until its final window, its device goes offline, or it goes quiet. */
function isLive(session: StreamSession, device: DeviceSummary): boolean {
  return (
    session.endedAt === undefined &&
    device.connected !== false &&
    Date.now() - Date.parse(session.lastWindowAt) < STALE_MS
  );
}

/** What a session is now, in a word or two. */
function sessionState(session: StreamSession, device?: DeviceSummary): string {
  if (session.endedAt !== undefined) return "ended";
  if (device?.connected === false) return "device offline";
  if (Date.now() - Date.parse(session.lastWindowAt) >= STALE_MS) {
    return "ended (no final window)";
  }
  return "live";
}

/** One session: header, tiles, charts and links. */
function Session({
  session,
  windows,
  stepMs,
  live,
  device,
  refresh,
}: {
  session: StreamSession;
  windows: readonly MetricsWindow[];
  stepMs: number;
  live: boolean;
  device?: DeviceSummary;
  refresh: React.ReactNode;
}) {
  const latest = windows.at(-1);
  const points = timeline(windows, stepMs);
  const length =
    Date.parse(session.endedAt ?? session.lastWindowAt) -
    Date.parse(session.startedAt);
  return (
    <section className="mb-8">
      <div className="mb-4 flex items-start justify-between gap-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <Term name="Stream">
            <span className="font-mono">{session.streamId}</span>
          </Term>
          <Term name="Output">
            {session.outputId ?? "–"}
            {session.transport !== undefined &&
              ` (${session.transport.toUpperCase()})`}
          </Term>
          <Term name="State">
            {sessionState(session, device)}
            {live && " · updates every 10 s"}
          </Term>
          <Term name="Session">
            started {new Date(session.startedAt).toLocaleString()}, length{" "}
            {duration(length)}
          </Term>
          <Term name="Latest window">
            {ago(session.lastWindowAt)}
            {session.windowsMissing > 0 &&
              ` · ${session.windowsMissing} of ${session.windowsReceived + session.windowsMissing} windows missing`}
          </Term>
        </dl>
        {refresh}
      </div>
      {!session.windowsAvailable ? (
        <>
          <p className="mb-4 text-gray-700 dark:text-gray-300">
            This session's windows have expired (they're kept 14 days): only its
            summary is left.
          </p>
          <SummaryTiles session={session} />
          <LinksTable session={session} />
        </>
      ) : (
        <>
          <Tiles session={session} latest={latest} />
          {windows.length === 0 ? (
            <p className="mb-4 text-gray-700 dark:text-gray-300">
              No windows yet.
            </p>
          ) : (
            <>
              <BitrateChart points={points} />
              <LinksChart points={points} />
            </>
          )}
          <LinksTable session={session} latest={latest} />
        </>
      )}
    </section>
  );
}

function Term({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-gray-600 dark:text-gray-400">{name}</dt>
      <dd className="text-gray-900 dark:text-gray-100">{children}</dd>
    </>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-gray-200 p-3 dark:border-gray-800">
      <div className="text-xs text-gray-600 dark:text-gray-400">{label}</div>
      <div className="text-xl font-semibold tabular-nums text-gray-900 dark:text-gray-100">
        {value}
      </div>
    </div>
  );
}

const tilesClass = "mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5";

/** The latest window's figures (and the session's dropped frames). */
function Tiles({
  session,
  latest,
}: {
  session: StreamSession;
  latest?: MetricsWindow;
}) {
  const rtts = (latest?.links ?? [])
    .map((l) => l.rttMs?.max)
    .filter((v): v is number => v !== undefined);
  const active = latest?.activeLinks;
  return (
    <div className={tilesClass}>
      <Tile
        label="Encoder bitrate"
        value={unit(latest?.encoder?.bitrateKbps?.avg, "kbps")}
      />
      <Tile label="Encoder fps" value={unit(latest?.encoder?.fps?.avg, "")} />
      <Tile
        label="Dropped frames (window / session)"
        value={`${latest?.encoder?.dropFrames ?? "–"} / ${session.droppedFrames ?? "–"}`}
      />
      <Tile
        label="Active links"
        value={
          active === undefined
            ? "–"
            : `${active.min === active.max ? active.min : `${active.min}–${active.max}`} / ${latest?.totalLinks ?? "–"}`
        }
      />
      <Tile
        label="Highest link RTT"
        value={unit(rtts.length === 0 ? undefined : Math.max(...rtts), "ms")}
      />
    </div>
  );
}

/** A session's own figures, for one whose windows have expired. */
function SummaryTiles({ session }: { session: StreamSession }) {
  return (
    <div className={tilesClass}>
      <Tile
        label="Encoder bitrate (avg)"
        value={unit(session.encoderBitrateKbps?.avg, "kbps")}
      />
      <Tile
        label="Encoder bitrate (max)"
        value={unit(session.encoderBitrateKbps?.max, "kbps")}
      />
      <Tile
        label="Dropped frames"
        value={String(session.droppedFrames ?? "–")}
      />
      <Tile
        label="Fewer links than configured"
        value={
          session.degradedLinkSeconds === undefined
            ? "–"
            : duration(session.degradedLinkSeconds * 1000)
        }
      />
      <Tile label="Highest link RTT" value={unit(session.maxLinkRttMs, "ms")} />
    </div>
  );
}

/** The charts' points: each window, with a `null` where windows are missing. */
interface Points {
  readonly times: readonly number[];
  readonly windows: readonly (MetricsWindow | null)[];
  readonly gaps: readonly Gap[];
}

/**
 * The windows as points. A gap is a missing `seq` between two windows as sent,
 * or more time between two points than the first covers.
 */
function timeline(windows: readonly MetricsWindow[], stepMs: number): Points {
  const times: number[] = [];
  const points: (MetricsWindow | null)[] = [];
  const gaps: Gap[] = [];
  let previous: { window: MetricsWindow; end: number } | undefined;
  for (const window of windows) {
    const start = Date.parse(window.start);
    if (previous !== undefined) {
      const tolerance = Math.max(5_000, previous.window.durationMs / 2);
      const missingSeq = stepMs === 0 && window.seq > previous.window.seq + 1;
      if (missingSeq || start - previous.end > tolerance) {
        times.push(previous.end);
        points.push(null);
        gaps.push([previous.end, start]);
      }
    }
    times.push(start);
    points.push(window);
    previous = {
      window,
      end: start + Math.max(window.durationMs, window.windows > 1 ? stepMs : 0),
    };
  }
  return { times, windows: points, gaps };
}

function BitrateChart({ points }: { points: Points }) {
  const pick = (f: (w: MetricsWindow) => number | undefined) =>
    points.windows.map((w) => (w === null ? null : (f(w) ?? null)));
  const avg = pick((w) => w.encoder?.bitrateKbps?.avg);
  const min = pick((w) => w.encoder?.bitrateKbps?.min);
  const max = pick((w) => w.encoder?.bitrateKbps?.max);
  const source = pick((w) => w.sourceKbps?.avg);
  const lines: Line[] = [
    { values: max, colour: 1, scale: "kbps", hidden: true },
    { values: min, colour: 1, scale: "kbps", hidden: true },
    { values: avg, colour: 1, scale: "kbps" },
    { values: source, colour: 2, scale: "kbps", dash: [6, 4] },
  ];
  const columns: Column[] = [
    { label: "Encoder", unit: "kbps", values: avg, colour: 1 },
    { label: "Encoder min", unit: "kbps", values: min },
    { label: "Encoder max", unit: "kbps", values: max },
    { label: "Ingest source", unit: "kbps", values: source, colour: 2 },
  ];
  return (
    <TimeChart
      title="Bitrate: encoder (average, shaded from minimum to maximum) and ingest source"
      times={points.times}
      lines={lines}
      bands={[{ upper: 0, lower: 1, colour: 1 }]}
      axes={[{ scale: "kbps", unit: "kbps", side: "left" }]}
      gaps={points.gaps}
      columns={columns}
    />
  );
}

/** Each link's bitrate (stacked) and RTT (dashed), by interface. */
function LinksChart({ points }: { points: Points }) {
  const interfaces = linkNames(points.windows);
  if (interfaces.length === 0) {
    return null;
  }
  const lines: Line[] = [];
  const bands: Band[] = [];
  const columns: Column[] = [];
  const stacked: (number | null)[] = points.windows.map((w) =>
    w === null ? null : 0,
  );
  interfaces.forEach(({ name, kind }, i) => {
    const colour = ((i % 6) + 1) as Colour;
    const link = (w: MetricsWindow | null): WindowLink | undefined =>
      w?.links.find((l) => l.interface === name);
    const bitrate = points.windows.map((w) =>
      w === null ? null : (link(w)?.bitrateKbps?.avg ?? null),
    );
    const below = [...stacked];
    bitrate.forEach((v, j) => {
      if (stacked[j] !== null) stacked[j] = stacked[j]! + (v ?? 0);
    });
    lines.push({ values: [...stacked], colour, scale: "kbps", fill: i === 0 });
    if (i > 0) {
      lines.push({ values: below, colour, scale: "kbps", hidden: true });
      bands.push({ upper: lines.length - 2, lower: lines.length - 1, colour });
    }
    const rtt = points.windows.map((w) => link(w)?.rttMs?.avg ?? null);
    lines.push({ values: rtt, colour, scale: "ms", dash: [2, 3] });
    const label = `${name} (${kindName(kind)})`;
    columns.push({
      label: `${label} bitrate`,
      unit: "kbps",
      values: bitrate,
      colour,
    });
    columns.push({ label: `${label} RTT`, unit: "ms", values: rtt, colour });
  });
  return (
    <TimeChart
      title="Links: bitrate (stacked areas, left axis) and RTT (dotted lines, right axis), by interface"
      times={points.times}
      lines={lines}
      bands={bands}
      axes={[
        { scale: "kbps", unit: "kbps", side: "left" },
        { scale: "ms", unit: "ms", side: "right" },
      ]}
      gaps={points.gaps}
      columns={columns}
    />
  );
}

/** Every link in the windows, in the order they first appear. */
function linkNames(
  windows: readonly (MetricsWindow | null)[],
): { name: string; kind: string }[] {
  const seen = new Map<string, string>();
  for (const w of windows) {
    for (const link of w?.links ?? []) {
      if (!seen.has(link.interface)) seen.set(link.interface, link.kind);
    }
  }
  return [...seen].map(([name, kind]) => ({ name, kind }));
}

function kindName(kind: string): string {
  const names: Record<string, string> = {
    wifi: "Wi-Fi",
    ethernet: "Ethernet",
    cellular: "cellular",
    modem: "cellular",
    usb: "USB",
  };
  return names[kind] ?? kind;
}

/** Per link: the session's totals and the latest window's figures. */
function LinksTable({
  session,
  latest,
}: {
  session: StreamSession;
  latest?: MetricsWindow;
}) {
  if (session.links.length === 0) {
    return null;
  }
  const now = (name: string) => latest?.links.find((l) => l.interface === name);
  return (
    <>
      <h2 className="mb-2 text-lg font-medium text-gray-900 dark:text-gray-100">
        Links
      </h2>
      <Table
        head={[
          "Link",
          "Connected",
          "Weak",
          "NAKs",
          "Avg bitrate",
          "Max RTT",
          "Loss now",
          "Wi-Fi signal",
          "Shaping rate",
        ]}
      >
        {session.links.map((link) => {
          const current = now(link.interface);
          return (
            <tr key={link.interface}>
              <td className="py-2 pr-4">
                <span className="font-mono">{link.interface}</span> (
                {kindName(link.kind)})
              </td>
              <td className="py-2 pr-4">
                {duration(link.connectedSeconds * 1000)}
              </td>
              <td className="py-2 pr-4">
                {link.weakSeconds === undefined
                  ? "–"
                  : duration(link.weakSeconds * 1000)}
              </td>
              <td className="py-2 pr-4">{link.naks ?? "–"}</td>
              <td className="py-2 pr-4">
                {unit(link.bitrateKbps?.avg, "kbps")}
              </td>
              <td className="py-2 pr-4">{unit(link.rttMs?.max, "ms")}</td>
              <td className="py-2 pr-4">
                {current?.ccLossPermille === undefined
                  ? "–"
                  : `${format(current.ccLossPermille.avg)} ‰`}
              </td>
              <td className="py-2 pr-4">
                {unit(current?.wifiSignalDbm, "dBm")}
              </td>
              <td className="py-2 pr-4">
                {unit(current?.shapingRateKbps, "kbps")}
              </td>
            </tr>
          );
        })}
      </Table>
      {latest === undefined && session.windowsAvailable === false && (
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
          The latest-window figures expired with the windows.
        </p>
      )}
    </>
  );
}

/** The stream's sessions, newest first, each linked. */
function Sessions({
  deviceId,
  streamId,
  current,
}: {
  deviceId: string;
  streamId: string;
  current?: string;
}) {
  const [sessions, setSessions] = useState<StreamSession[]>();
  const [next, setNext] = useState<string>();
  const [error, setError] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    (token?: string) => {
      setBusy(true);
      listStreamSessions(deviceId, streamId, token)
        .then(
          (page) => {
            setSessions((before) =>
              token === undefined
                ? page.sessions
                : [...(before ?? []), ...page.sessions],
            );
            setNext(page.nextToken);
            setError(undefined);
          },
          (failure: unknown) =>
            setError(
              failure instanceof Error ? failure : new Error(String(failure)),
            ),
        )
        .finally(() => setBusy(false));
    },
    [deviceId, streamId],
  );
  useEffect(() => load(), [load]);
  return (
    <section>
      <h2 className="mb-2 text-lg font-medium text-gray-900 dark:text-gray-100">
        Sessions
      </h2>
      {error !== undefined && <Failure error={error} />}
      {sessions === undefined && error === undefined && (
        <p className="text-gray-600 dark:text-gray-400">Loading sessions…</p>
      )}
      {sessions !== undefined && sessions.length === 0 && (
        <p className="text-gray-700 dark:text-gray-300">
          No sessions in the last 28 days.
        </p>
      )}
      {sessions !== undefined && sessions.length > 0 && (
        <Table
          head={["Started", "Length", "Windows", "Avg bitrate", "State", ""]}
        >
          {sessions.map((s) => (
            <tr key={s.sessionId}>
              <td className="py-2 pr-4">
                {new Date(s.startedAt).toLocaleString()}
              </td>
              <td className="py-2 pr-4">
                {duration(
                  Date.parse(s.endedAt ?? s.lastWindowAt) -
                    Date.parse(s.startedAt),
                )}
              </td>
              <td className="py-2 pr-4">
                {s.windowsReceived}
                {s.windowsMissing > 0 && ` (${s.windowsMissing} missing)`}
                {!s.windowsAvailable && " · summary only"}
              </td>
              <td className="py-2 pr-4">
                {unit(s.encoderBitrateKbps?.avg, "kbps")}
              </td>
              <td className="py-2 pr-4">{sessionState(s)}</td>
              <td className="py-2 pr-4">
                {s.sessionId === current ? (
                  <span className="text-gray-600 dark:text-gray-400">
                    Shown
                  </span>
                ) : (
                  <Link
                    to={`?session=${encodeURIComponent(s.sessionId)}`}
                    className="text-sky-700 hover:underline dark:text-sky-400"
                  >
                    View
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {next !== undefined && (
        <button
          type="button"
          className={`${buttonClass} mt-2`}
          disabled={busy}
          onClick={() => load(next)}
        >
          {busy ? "Loading…" : "More sessions"}
        </button>
      )}
    </section>
  );
}

/** A figure with its unit, or a dash. */
function unit(value: number | undefined, name: string): string {
  return value === undefined
    ? "–"
    : `${format(value)}${name === "" ? "" : ` ${name}`}`;
}

/** A length of time: 42 s, 12 min, 1 h 5 min. */
function duration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}
