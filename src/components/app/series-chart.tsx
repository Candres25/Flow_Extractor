import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatValue } from "@/lib/format";

interface Props {
  points: { x: number; y: number }[];
  xLabel: string;
  yLabel: string;
  color: string;
  step?: boolean;
}

export function SeriesChart({ points, xLabel, yLabel, color, step = false }: Props) {
  if (points.length < 2) {
    return (
      <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
        Se necesitan al menos dos puntos numéricos para graficar.
      </p>
    );
  }
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
            <XAxis
              dataKey="x"
              type="number"
              domain={["dataMin", "dataMax"]}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={(v: number) => formatValue(Number(v.toPrecision(4)))}
              stroke="var(--border)"
            />
            <YAxis
              width={52}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={(v: number) => formatValue(Number(v.toPrecision(4)))}
              stroke="var(--border)"
              domain={["auto", "auto"]}
            />
            <Tooltip
              formatter={(value) => [formatValue(Number(value)), yLabel]}
              labelFormatter={(value) => `${xLabel}: ${formatValue(Number(value))}`}
              contentStyle={{
                background: "var(--popover)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            <Line
              type={step ? "stepAfter" : "monotone"}
              dataKey="y"
              stroke={color}
              strokeWidth={2}
              dot={points.length <= 40 ? { r: 2.5, fill: color } : false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-center text-[11px] text-muted-foreground">
        {xLabel} → {yLabel}
      </p>
    </div>
  );
}
