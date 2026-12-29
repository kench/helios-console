/**
 * A time-series chart: uPlot on a canvas, with a text readout of the point
 * under the cursor (the latest by default) and a "Show as table" toggle, since
 * a canvas can't be read by screen readers.
 *
 * uPlot sets styles only through the DOM's style properties, which the
 * console's content security policy (`style-src 'self'`) allows; its
 * stylesheet is bundled with the console's own.
 */

import { type ReactNode, useEffect, useRef, useState } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

import { buttonClass } from "./page";

/** A chart colour: one of the `--chart-*` properties in app.css. */
export type Colour = 1 | 2 | 3 | 4 | 5 | 6;

/** The swatch class for each colour (whole class names, for Tailwind). */
export const SWATCH: Record<Colour, string> = {
  1: "bg-(--chart-1)",
  2: "bg-(--chart-2)",
  3: "bg-(--chart-3)",
  4: "bg-(--chart-4)",
  5: "bg-(--chart-5)",
  6: "bg-(--chart-6)",
};

/** A drawn series. `null` values break the line. */
export interface Line {
  readonly values: readonly (number | null)[];
  readonly colour: Colour;
  /** The axis it's measured on: one of the chart's {@link Axis} scales. */
  readonly scale: string;
  readonly dash?: readonly number[];
  /** Fills down to zero (a stacked series' first layer). */
  readonly fill?: boolean;
  /** Not drawn: the edge of a {@link Band}. */
  readonly hidden?: boolean;
}

/** Shading between two lines (indexes into the chart's lines). */
export interface Band {
  readonly upper: number;
  readonly lower: number;
  readonly colour: Colour;
}

export interface Axis {
  readonly scale: string;
  readonly unit: string;
  readonly side: "left" | "right";
}

/** A figure in the readout and the table: what a line shows, as numbers. */
export interface Column {
  readonly label: string;
  readonly unit: string;
  readonly values: readonly (number | null)[];
  readonly colour?: Colour;
}

/** A time with no data, from and to, in milliseconds since the epoch. */
export type Gap = readonly [number, number];

export interface TimeChartProps {
  /** Names the chart, for the table's caption and the canvas's label. */
  readonly title: string;
  /** Each point's time, in milliseconds since the epoch, ascending. */
  readonly times: readonly number[];
  readonly lines: readonly Line[];
  readonly bands?: readonly Band[];
  readonly axes: readonly Axis[];
  /** Shaded: missing windows. */
  readonly gaps: readonly Gap[];
  readonly columns: readonly Column[];
  readonly height?: number;
}

/** Creates the chart, resizes it with the page and destroys it on unmount. */
export function TimeChart(props: TimeChartProps) {
  const { title, times, columns, height = 240 } = props;
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<uPlot | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const dark = useDarkMode();

  // The options change with the data's shape and the colour scheme; a new
  // shape or scheme makes a new chart, new data alone goes to setData.
  const shape = JSON.stringify([
    props.lines.map((l) => [l.colour, l.scale, l.dash, l.fill, l.hidden]),
    props.bands,
    props.axes,
    height,
    dark,
  ]);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const element = box.current;
    if (element === null) {
      return;
    }
    const made = new uPlot(
      options(latest.current, element.clientWidth, setCursor),
      data(latest.current),
      element,
    );
    chart.current = made;
    const resize = new ResizeObserver(() => {
      if (element.clientWidth > 0 && element.clientWidth !== made.width) {
        made.setSize({ width: element.clientWidth, height: made.height });
      }
    });
    resize.observe(element);
    return () => {
      resize.disconnect();
      made.destroy();
      chart.current = null;
    };
  }, [shape]);

  useEffect(() => {
    // The gaps are drawn from the latest props (in the draw hook).
    chart.current?.setData(data(props));
  }, [props.times, props.lines, props.gaps]);

  const shown = cursor ?? lastIndex(columns, times.length);
  return (
    <figure className="mb-6">
      <figcaption className="mb-1 flex items-center justify-between">
        <span className="font-medium text-gray-900 dark:text-gray-100">
          {title}
        </span>
        <button
          type="button"
          className={buttonClass}
          aria-pressed={table}
          onClick={() => setTable((t) => !t)}
        >
          {table ? "Show as chart" : "Show as table"}
        </button>
      </figcaption>
      <div
        ref={box}
        role="img"
        aria-label={`${title}: chart. The figures are below it, and in its table.`}
        hidden={table}
        className="w-full"
      />
      {!table && (
        <p
          aria-live="polite"
          className="mt-1 min-h-5 text-sm text-gray-700 dark:text-gray-300"
        >
          {readout(columns, times, shown)}
        </p>
      )}
      {table && <ChartTable title={title} times={times} columns={columns} />}
    </figure>
  );
}

/** Whether the page is in dark mode, following the system's setting. */
function useDarkMode(): boolean {
  const [dark, setDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const change = () => setDark(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return dark;
}

/**
 * A `--chart-*` property's colour, resolved by the browser, with `alpha`
 * (0 to 1). Read through a probe element, so the theme's own colour functions
 * (oklch) and dark mode apply.
 */
function colour(name: string, alpha = 1): string {
  const probe = document.createElement("span");
  probe.hidden = true;
  probe.style.color =
    alpha === 1
      ? `var(--${name})`
      : `color-mix(in srgb, var(--${name}) ${Math.round(alpha * 100)}%, transparent)`;
  document.body.append(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}

function options(
  props: TimeChartProps,
  width: number,
  onCursor: (index: number | null) => void,
): uPlot.Options {
  const axisColour = colour("chart-axis");
  const grid = { stroke: colour("chart-grid"), width: 1 };
  const font = "12px ui-sans-serif, system-ui, sans-serif";
  const scales: uPlot.Scales = { x: { time: true } };
  for (const axis of props.axes) {
    scales[axis.scale] = {
      range: (_u, _min, max) => [0, max > 0 ? max * 1.1 : 1],
    };
  }
  const series: uPlot.Series[] = [
    {},
    ...props.lines.map(
      (line): uPlot.Series => ({
        scale: line.scale,
        stroke: line.hidden ? "transparent" : colour(`chart-${line.colour}`),
        width: line.hidden ? 0 : 2,
        dash: line.dash === undefined ? undefined : [...line.dash],
        fill: line.fill ? colour(`chart-${line.colour}`, 0.35) : undefined,
        points: { show: false },
        spanGaps: false,
      }),
    ),
  ];
  const gapFill = colour("chart-gap", 0.25);
  return {
    width: Math.max(width, 200),
    height: props.height ?? 240,
    scales,
    series,
    bands: (props.bands ?? []).map((band) => ({
      series: [band.upper + 1, band.lower + 1],
      fill: colour(`chart-${band.colour}`, 0.2),
    })),
    axes: [
      { stroke: axisColour, grid, ticks: grid, font },
      ...props.axes.map(
        (axis): uPlot.Axis => ({
          scale: axis.scale,
          side: axis.side === "left" ? 3 : 1,
          stroke: axisColour,
          grid: axis.side === "left" ? grid : { show: false },
          ticks: grid,
          font,
          size: 80,
          values: (_u, splits) =>
            splits.map((v) => `${compact(v)} ${axis.unit}`),
        }),
      ),
    ],
    legend: { show: false },
    cursor: { points: { show: false } },
    hooks: {
      setCursor: [(u) => onCursor(u.cursor.idx ?? null)],
      drawAxes: [(u) => drawGaps(u, gapFill)],
    },
  };
}

/** Shades the chart's gaps (from the chart's data, see {@link data}). */
function drawGaps(u: uPlot, fill: string) {
  const gaps = gapsOf.get(u.data) ?? [];
  const { ctx, bbox } = u;
  ctx.save();
  ctx.fillStyle = fill;
  for (const [from, to] of gaps) {
    const left = u.valToPos(from / 1000, "x", true);
    const right = u.valToPos(to / 1000, "x", true);
    const x = Math.max(left, bbox.left);
    const w = Math.min(right, bbox.left + bbox.width) - x;
    if (w > 0) {
      ctx.fillRect(x, bbox.top, w, bbox.height);
    }
  }
  ctx.restore();
}

/** The gaps of each data set given to uPlot, for {@link drawGaps}. */
const gapsOf = new WeakMap<uPlot.AlignedData, readonly Gap[]>();

function data(props: TimeChartProps): uPlot.AlignedData {
  const aligned: uPlot.AlignedData = [
    props.times.map((t) => t / 1000),
    ...props.lines.map((line) => [...line.values]),
  ];
  gapsOf.set(aligned, props.gaps);
  return aligned;
}

/** The last point with any figure: the readout's default. */
function lastIndex(columns: readonly Column[], length: number): number | null {
  for (let i = length - 1; i >= 0; i--) {
    if (columns.some((c) => c.values[i] != null)) {
      return i;
    }
  }
  return null;
}

/** The figures at point `index`, as text. */
function readout(
  columns: readonly Column[],
  times: readonly number[],
  index: number | null,
): ReactNode {
  if (index === null || times[index] === undefined) {
    return "No data.";
  }
  const figures = columns
    .filter((c) => c.values[index] != null)
    .map((c) => `${c.label} ${format(c.values[index]!)} ${c.unit}`);
  return `${clock(times[index])}: ${figures.length === 0 ? "no data (missing windows)" : figures.join(", ")}.`;
}

/** The chart's figures as a table, one row per point. */
function ChartTable({
  title,
  times,
  columns,
}: {
  title: string;
  times: readonly number[];
  columns: readonly Column[];
}) {
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{title}</caption>
        <thead className="sticky top-0 border-b border-gray-200 bg-white text-gray-600 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-400">
          <tr>
            <th className="py-2 pr-4 font-medium">Time</th>
            {columns.map((c) => (
              <th key={c.label} className="py-2 pr-4 font-medium">
                {c.colour !== undefined && (
                  <span
                    aria-hidden="true"
                    className={`mr-1 inline-block size-2.5 rounded-sm ${SWATCH[c.colour]}`}
                  />
                )}
                {c.label} ({c.unit})
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 text-gray-900 dark:divide-gray-900 dark:text-gray-100">
          {times.map((time, i) =>
            columns.every((c) => c.values[i] == null) ? (
              <tr key={i}>
                <td className="py-1 pr-4">{clock(time)}</td>
                <td
                  colSpan={columns.length}
                  className="py-1 pr-4 text-gray-600 dark:text-gray-400"
                >
                  Missing windows
                </td>
              </tr>
            ) : (
              <tr key={i}>
                <td className="py-1 pr-4">{clock(time)}</td>
                {columns.map((c) => (
                  <td key={c.label} className="py-1 pr-4 tabular-nums">
                    {c.values[i] == null ? "–" : format(c.values[i]!)}
                  </td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

/** A time of day, local. */
export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString();
}

/** A figure with at most one decimal. */
export function format(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

/** An axis value: 1500 → 1.5k. */
function compact(value: number): string {
  return value.toLocaleString(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
}
