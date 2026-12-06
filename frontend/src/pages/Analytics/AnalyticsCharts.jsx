import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

// Chart palette (kept in sync with the app's status colours)
const COLORS = {
  primary: "#2563eb",
  success: "#16a34a",
  warning: "#d97706",
  danger: "#dc2626",
  info: "#0284c7",
  neutral: "#94a3b8",
  grid: "#eef0f3",
  axis: "#64748b",
};

const THRESHOLD = 75;

const axisProps = {
  tick: { fontSize: 12, fill: COLORS.axis },
  tickLine: false,
  axisLine: { stroke: COLORS.grid },
};

const pctAxisProps = {
  ...axisProps,
  domain: [0, 100],
  ticks: [0, 25, 50, 75, 100],
  tickFormatter: (v) => `${v}%`,
  width: 44,
};

const thresholdColor = (rate) =>
  rate >= THRESHOLD ? COLORS.success : rate >= 60 ? COLORS.warning : COLORS.danger;

const formatShortDate = (dateStr) => {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

// Shared card-styled tooltip
function ChartTooltip({ active, payload, label, rows, title }) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0].payload;
  const items = rows ? rows(datum) : payload.map((p) => ({ label: p.name, value: p.value, color: p.color }));
  return (
    <div className="an-tooltip">
      <div className="an-tooltip-title">{title ? title(datum, label) : label}</div>
      {items.map((item) => (
        <div className="an-tooltip-row" key={item.label}>
          <span className="an-tooltip-label">
            {item.color && <span className="an-tooltip-swatch" style={{ background: item.color }} />}
            {item.label}
          </span>
          <span className="an-tooltip-value">{item.value}</span>
        </div>
      ))}
    </div>
  );
}

const legendProps = {
  iconType: "circle",
  iconSize: 8,
  wrapperStyle: { fontSize: 12, color: COLORS.axis, paddingTop: 8 },
};

const thresholdLine = (
  <ReferenceLine
    y={THRESHOLD}
    stroke={COLORS.danger}
    strokeDasharray="4 4"
    strokeOpacity={0.7}
    ifOverflow="extendDomain"
  />
);

// ---------------------------------------------------------------------
// Monthly: stacked status bars + rate line on a second axis
// ---------------------------------------------------------------------
export function MonthlyChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <ComposedChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
        <CartesianGrid stroke={COLORS.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps} />
        <YAxis yAxisId="count" {...axisProps} width={44} allowDecimals={false} />
        <YAxis yAxisId="rate" orientation="right" {...pctAxisProps} />
        <Tooltip
          cursor={{ fill: "rgba(148, 163, 184, 0.12)" }}
          content={
            <ChartTooltip
              rows={(d) => [
                { label: "Present", value: d.present, color: COLORS.success },
                { label: "Late", value: d.late, color: COLORS.warning },
                { label: "Absent", value: d.absent, color: COLORS.danger },
                { label: "Excused", value: d.excused, color: COLORS.info },
                { label: "Attendance rate", value: `${d.rate}%`, color: COLORS.primary },
              ]}
            />
          }
        />
        <Legend {...legendProps} />
        <Bar yAxisId="count" dataKey="present" name="Present" stackId="s" fill={COLORS.success} maxBarSize={48} />
        <Bar yAxisId="count" dataKey="late" name="Late" stackId="s" fill={COLORS.warning} maxBarSize={48} />
        <Bar yAxisId="count" dataKey="absent" name="Absent" stackId="s" fill={COLORS.danger} maxBarSize={48} />
        <Bar
          yAxisId="count"
          dataKey="excused"
          name="Excused"
          stackId="s"
          fill={COLORS.info}
          maxBarSize={48}
          radius={[4, 4, 0, 0]}
        />
        <Line
          yAxisId="rate"
          type="monotone"
          dataKey="rate"
          name="Rate %"
          stroke={COLORS.primary}
          strokeWidth={2}
          dot={{ r: 3, fill: COLORS.primary, strokeWidth: 0 }}
          activeDot={{ r: 5 }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------
// Daily trend: rate area with dashed 75% reference
// ---------------------------------------------------------------------
export function DailyTrendChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
        <defs>
          <linearGradient id="anDailyFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={COLORS.primary} stopOpacity={0.18} />
            <stop offset="100%" stopColor={COLORS.primary} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={COLORS.grid} vertical={false} />
        <XAxis dataKey="date" {...axisProps} tickFormatter={formatShortDate} minTickGap={24} />
        <YAxis {...pctAxisProps} />
        {thresholdLine}
        <Tooltip
          content={
            <ChartTooltip
              title={(d) => formatShortDate(d.date)}
              rows={(d) => [
                { label: "Attendance rate", value: `${d.rate}%`, color: COLORS.primary },
                { label: "Records", value: d.total },
              ]}
            />
          }
        />
        <Area
          type="monotone"
          dataKey="rate"
          name="Rate"
          stroke={COLORS.primary}
          strokeWidth={2}
          fill="url(#anDailyFill)"
          dot={false}
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------
// Subject-wise: horizontal bars coloured by threshold
// ---------------------------------------------------------------------
export function SubjectChart({ data }) {
  const height = Math.max(200, data.length * 40 + 40);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={COLORS.grid} horizontal={false} />
        <XAxis type="number" {...pctAxisProps} />
        <YAxis type="category" dataKey="code" {...axisProps} width={64} />
        <ReferenceLine x={THRESHOLD} stroke={COLORS.danger} strokeDasharray="4 4" strokeOpacity={0.7} />
        <Tooltip
          cursor={{ fill: "rgba(148, 163, 184, 0.12)" }}
          content={
            <ChartTooltip
              title={(d) => `${d.code} - ${d.name}`}
              rows={(d) => [
                { label: "Attendance rate", value: `${d.rate}%`, color: thresholdColor(d.rate) },
                { label: "Lectures conducted", value: d.conducted },
                { label: "Students below 75%", value: d.defaulters },
              ]}
            />
          }
        />
        <Bar dataKey="rate" name="Rate" radius={[0, 4, 4, 0]} maxBarSize={22}>
          {data.map((d) => (
            <Cell key={d.subjectId || d.code} fill={thresholdColor(d.rate)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------
// Class comparison: bars per class, defaulters in tooltip
// ---------------------------------------------------------------------
export function ClassChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
        <CartesianGrid stroke={COLORS.grid} vertical={false} />
        <XAxis
          dataKey="name"
          {...axisProps}
          interval={0}
          tickFormatter={(v) => (v.length > 16 ? `${v.slice(0, 15)}…` : v)}
        />
        <YAxis {...pctAxisProps} />
        {thresholdLine}
        <Tooltip
          cursor={{ fill: "rgba(148, 163, 184, 0.12)" }}
          content={
            <ChartTooltip
              title={(d) => d.name}
              rows={(d) => [
                { label: "Attendance rate", value: `${d.rate}%`, color: thresholdColor(d.rate) },
                { label: "Students", value: d.students },
                { label: "Below 75%", value: d.defaulters, color: COLORS.danger },
                { label: "Lectures conducted", value: d.conducted },
              ]}
            />
          }
        />
        <Bar dataKey="rate" name="Rate" radius={[4, 4, 0, 0]} maxBarSize={56}>
          {data.map((d) => (
            <Cell key={d.classSectionId} fill={d.rate >= THRESHOLD ? COLORS.primary : thresholdColor(d.rate)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------
// Weekday pattern: small bar chart
// ---------------------------------------------------------------------
export function WeekdayChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
        <CartesianGrid stroke={COLORS.grid} vertical={false} />
        <XAxis dataKey="day" {...axisProps} />
        <YAxis {...pctAxisProps} />
        {thresholdLine}
        <Tooltip
          cursor={{ fill: "rgba(148, 163, 184, 0.12)" }}
          content={
            <ChartTooltip
              rows={(d) => [
                { label: "Attendance rate", value: `${d.rate}%`, color: thresholdColor(d.rate) },
                { label: "Records", value: d.total },
              ]}
            />
          }
        />
        <Bar dataKey="rate" name="Rate" radius={[4, 4, 0, 0]} maxBarSize={36}>
          {data.map((d) => (
            <Cell key={d.day} fill={d.rate >= THRESHOLD ? COLORS.primary : thresholdColor(d.rate)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ---------------------------------------------------------------------
// Student weekly trend (modal)
// ---------------------------------------------------------------------
export function StudentTrendChart({ data }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
        <CartesianGrid stroke={COLORS.grid} vertical={false} />
        <XAxis dataKey="label" {...axisProps} minTickGap={16} />
        <YAxis {...pctAxisProps} />
        {thresholdLine}
        <Tooltip
          content={
            <ChartTooltip
              title={(d) => `Week of ${d.label}`}
              rows={(d) => [
                { label: "Weekly rate", value: `${d.rate}%`, color: COLORS.primary },
                { label: "Cumulative rate", value: `${d.cumulativeRate}%`, color: COLORS.neutral },
                { label: "Attended", value: `${d.attended} / ${d.total}` },
              ]}
            />
          }
        />
        <Legend {...legendProps} />
        <Line
          type="monotone"
          dataKey="rate"
          name="Weekly rate"
          stroke={COLORS.primary}
          strokeWidth={2}
          dot={{ r: 3, fill: COLORS.primary, strokeWidth: 0 }}
        />
        <Line
          type="monotone"
          dataKey="cumulativeRate"
          name="Cumulative rate"
          stroke={COLORS.neutral}
          strokeWidth={2}
          strokeDasharray="5 4"
          dot={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
