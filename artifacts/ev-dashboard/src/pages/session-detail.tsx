import { useState, useEffect, useMemo } from "react";
import { Link, useParams } from "wouter";
import { motion } from "framer-motion";
import { format, formatDuration, intervalToDuration } from "date-fns";
import {
  ArrowLeft, BatteryCharging, Zap, Clock, Activity,
  Gauge, Thermometer, RadioTower, CheckCircle2, AlertCircle,
  PlugZap, Plug, Hash,
} from "lucide-react";
import {
  ResponsiveContainer, ComposedChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

interface SessionRecord {
  id: number;
  chargePointId: string;
  transactionId: number | null;
  idTag: string;
  startTime: string;
  endTime: string | null;
  status: string;
  meterStart: number;
  meterStop: number | null;
  createdAt: string;
}

interface TelemetryRecord {
  id: number;
  chargePointId: string;
  measurand: string;
  value: string;
  unit: string;
  time: string;
}

interface OcppLog {
  id: number;
  occurredAt: string;
  chargePointId: string | null;
  category: string;
  level: string;
  action: string;
  message: string;
  detail: string | null;
}

interface SessionStats {
  energyKwh: number | null;
  durationSeconds: number | null;
  peakPowerKw: number | null;
  avgPowerKw: number | null;
  startSoc: number | null;
  endSoc: number | null;
  startVoltage: number | null;
  endVoltage: number | null;
  startCurrent: number | null;
  endCurrent: number | null;
  minTemp: number | null;
  maxTemp: number | null;
  avgTemp: number | null;
}

interface SessionDetail {
  session: SessionRecord;
  telemetry: TelemetryRecord[];
  events: OcppLog[];
  stats: SessionStats;
}

// ─── Metric definitions ───────────────────────────────────────────────────────

type MetricKey = "power" | "energy" | "soc" | "voltage" | "current" | "temperature";

const METRICS: Record<MetricKey, {
  label: string; unit: string; color: string;
  yAxis: "left" | "right"; measurand: string; factor: number;
}> = {
  power:       { label: "Power",       unit: "kW",  color: "#06b6d4", yAxis: "left",  measurand: "Power.Active.Import",          factor: 0.001 },
  energy:      { label: "Energy",      unit: "kWh", color: "#8b5cf6", yAxis: "left",  measurand: "Energy.Active.Import.Register", factor: 0.001 },
  soc:         { label: "SoC",         unit: "%",   color: "#22c55e", yAxis: "right", measurand: "SoC",                           factor: 1 },
  voltage:     { label: "Voltage",     unit: "V",   color: "#f59e0b", yAxis: "right", measurand: "Voltage",                       factor: 1 },
  current:     { label: "Current",     unit: "A",   color: "#ef4444", yAxis: "right", measurand: "Current.Import",                factor: 1 },
  temperature: { label: "Plug Temp",   unit: "°C",  color: "#fb923c", yAxis: "right", measurand: "Temperature",                   factor: 1 },
};

// ─── Chart data pivot ─────────────────────────────────────────────────────────

interface ChartPoint {
  time: string;
  elapsedSec: number;
  elapsedLabel: string;
  power?: number;
  energy?: number;
  soc?: number;
  voltage?: number;
  current?: number;
  temperature?: number;
}

function pivotTelemetry(telemetry: TelemetryRecord[], sessionStart: Date, meterStart: number): ChartPoint[] {
  const buckets = new Map<string, ChartPoint>();

  for (const t of telemetry) {
    const ts   = new Date(t.time);
    const key  = String(Math.floor(ts.getTime() / 1000)); // 1-second buckets
    const elapsed = (ts.getTime() - sessionStart.getTime()) / 1000;
    const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
    const ss = String(Math.floor(elapsed % 60)).padStart(2, "0");

    if (!buckets.has(key)) {
      buckets.set(key, { time: t.time, elapsedSec: elapsed, elapsedLabel: `${mm}:${ss}` });
    }

    const pt = buckets.get(key)!;
    const v  = parseFloat(t.value);

    if (t.measurand === "Power.Active.Import")           pt.power       = v * 0.001;
    if (t.measurand === "Energy.Active.Import.Register") pt.energy      = (v - meterStart) * 0.001;
    if (t.measurand === "SoC")                           pt.soc         = v;
    if (t.measurand === "Voltage")                       pt.voltage     = v;
    if (t.measurand === "Current.Import")                pt.current     = v;
    if (t.measurand === "Temperature")                   pt.temperature = v;
  }

  return Array.from(buckets.values()).sort((a, b) => a.elapsedSec - b.elapsedSec);
}

// ─── Helper formatters ────────────────────────────────────────────────────────

function fmtDuration(seconds: number | null) {
  if (seconds == null) return "—";
  const d = intervalToDuration({ start: 0, end: seconds * 1000 });
  return formatDuration(d, { format: ["hours", "minutes", "seconds"] });
}

function fmtStat(v: number | null, decimals = 1, unit = "") {
  if (v == null) return "—";
  return `${v.toFixed(decimals)}${unit ? " " + unit : ""}`;
}

// ─── Custom tooltip ───────────────────────────────────────────────────────────

function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-slate-900/95 border border-border/60 rounded-xl px-4 py-3 shadow-2xl backdrop-blur-sm min-w-[160px]">
      <p className="text-xs text-muted-foreground mb-2 font-mono">+{label}</p>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-4 text-xs mb-1">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full" style={{ background: p.color }} />
            <span className="text-muted-foreground">{METRICS[p.dataKey as MetricKey]?.label ?? p.dataKey}</span>
          </span>
          <span className="font-mono font-semibold text-foreground">
            {typeof p.value === "number" ? p.value.toFixed(1) : p.value}
            {" "}{METRICS[p.dataKey as MetricKey]?.unit ?? ""}
          </span>
        </div>
      ))}
    </div>
  );
}

// ─── Stat card ────────────────────────────────────────────────────────────────

function StatCard({
  icon, label, value, sub, accent = false, className,
}: {
  icon: React.ReactNode; label: string; value: string; sub?: string;
  accent?: boolean; className?: string;
}) {
  return (
    <div className={cn(
      "rounded-2xl border p-5 flex flex-col gap-2 bg-card/40 backdrop-blur-sm shadow-lg",
      accent ? "border-primary/30 bg-primary/5" : "border-border/50",
      className,
    )}>
      <div className="flex items-center gap-2 text-muted-foreground text-xs uppercase tracking-wider font-semibold">
        {icon} {label}
      </div>
      <div className={cn("text-2xl font-bold font-mono", accent ? "text-primary" : "text-foreground")}>
        {value}
      </div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

// ─── Metric toggle ────────────────────────────────────────────────────────────

function MetricToggle({
  metricKey, active, onToggle,
}: { metricKey: MetricKey; active: boolean; onToggle: () => void }) {
  const m = METRICS[metricKey];
  return (
    <button
      onClick={onToggle}
      className={cn(
        "inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all",
        active
          ? "border-transparent text-foreground shadow-md"
          : "border-border/40 text-muted-foreground bg-transparent hover:border-border/70",
      )}
      style={active ? { background: m.color + "22", borderColor: m.color + "60", color: m.color } : {}}
    >
      <span
        className="w-2.5 h-2.5 rounded-full transition-opacity"
        style={{ background: m.color, opacity: active ? 1 : 0.35 }}
      />
      {m.label} ({m.unit})
    </button>
  );
}

// ─── Event timeline row ───────────────────────────────────────────────────────

const LOG_ICON: Record<string, React.ReactNode> = {
  Connected:         <PlugZap className="w-3.5 h-3.5 text-green-400" />,
  Disconnected:      <PlugZap className="w-3.5 h-3.5 text-amber-400" />,
  BootNotification:  <RadioTower className="w-3.5 h-3.5 text-blue-400" />,
  Heartbeat:         <Activity className="w-3.5 h-3.5 text-slate-400" />,
  StatusNotification:<Gauge className="w-3.5 h-3.5 text-indigo-400" />,
  StartTransaction:  <BatteryCharging className="w-3.5 h-3.5 text-cyan-400" />,
  StopTransaction:   <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />,
  MeterValues:       <Zap className="w-3.5 h-3.5 text-yellow-400" />,
};

const LEVEL_STYLE: Record<string, string> = {
  info:  "text-blue-400",
  warn:  "text-amber-400",
  error: "text-red-400",
};

// ─── Main component ───────────────────────────────────────────────────────────

export function SessionDetail() {
  const params = useParams<{ id: string }>();
  const sessionId = params.id;

  const [detail, setDetail] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]  = useState<string | null>(null);
  const [activeMetrics, setActiveMetrics] = useState<Set<MetricKey>>(
    new Set(["power", "soc", "energy"] as MetricKey[])
  );

  useEffect(() => {
    if (!sessionId) return;
    setLoading(true);
    fetch(`/api/v1/sessions/${sessionId}`, { credentials: "include" })
      .then(r => r.ok ? r.json() : Promise.reject(r.statusText))
      .then(d => setDetail(d))
      .catch(e => setError(String(e)))
      .finally(() => setLoading(false));
  }, [sessionId]);

  const chartData = useMemo(() => {
    if (!detail) return [];
    return pivotTelemetry(
      detail.telemetry,
      new Date(detail.session.startTime),
      detail.session.meterStart,
    );
  }, [detail]);

  const hasLeftAxis  = useMemo(() => (["power", "energy"] as MetricKey[]).some(k => activeMetrics.has(k)), [activeMetrics]);
  const hasRightAxis = useMemo(() => (["soc", "voltage", "current", "temperature"] as MetricKey[]).some(k => activeMetrics.has(k)), [activeMetrics]);

  function toggleMetric(k: MetricKey) {
    setActiveMetrics(prev => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-muted-foreground text-sm">Loading session…</span>
        </div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center space-y-3">
          <AlertCircle className="w-10 h-10 text-red-400 mx-auto" />
          <p className="text-muted-foreground">{error ?? "Session not found"}</p>
          <Link href="/"><Button variant="outline" size="sm"><ArrowLeft className="w-4 h-4 mr-2" />Back</Button></Link>
        </div>
      </div>
    );
  }

  const { session, stats, events } = detail;
  const isActive   = session.status === "Active";
  const startFmt   = format(new Date(session.startTime), "MMM d, yyyy HH:mm:ss");
  const endFmt     = session.endTime ? format(new Date(session.endTime), "MMM d, yyyy HH:mm:ss") : "Ongoing";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div
        className="fixed inset-0 -z-10 opacity-[0.03]"
        style={{ backgroundImage: "radial-gradient(circle at 20% 50%, #06b6d4 0%, transparent 60%), radial-gradient(circle at 80% 20%, #8b5cf6 0%, transparent 60%)" }}
      />

      {/* ─── Header ──────────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-border/40 bg-background/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center gap-4">
          <Link href="/">
            <button className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft className="w-4 h-4" /> Dashboard
            </button>
          </Link>
          <span className="text-border/60">|</span>
          <div className="flex items-center gap-3 flex-1">
            <BatteryCharging className="w-5 h-5 text-primary" />
            <h1 className="font-display font-bold text-lg text-foreground">
              Session <span className="text-primary">#{session.id}</span>
            </h1>
            <span className="text-muted-foreground text-sm hidden sm:block">— {session.chargePointId}</span>
            {isActive ? (
              <Badge variant="info" className="animate-pulse ml-auto sm:ml-2"><BatteryCharging className="w-3 h-3 mr-1" />Active</Badge>
            ) : (
              <Badge variant="secondary" className="ml-auto sm:ml-2"><CheckCircle2 className="w-3 h-3 mr-1" />Completed</Badge>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">

        {/* ─── Primary stats ───────────────────────────────────────────────── */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="grid grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <StatCard
            accent
            icon={<Zap className="w-3.5 h-3.5" />}
            label="Total Energy"
            value={stats.energyKwh != null ? `${stats.energyKwh.toFixed(1)} kWh` : "—"}
            sub={`${(session.meterStart / 1000).toFixed(1)} → ${session.meterStop != null ? (session.meterStop / 1000).toFixed(1) : "?"} kWh meter`}
          />
          <StatCard
            icon={<Clock className="w-3.5 h-3.5" />}
            label="Duration"
            value={stats.durationSeconds != null ? fmtDuration(stats.durationSeconds) : "Ongoing"}
            sub={`${startFmt} → ${endFmt}`}
          />
          <StatCard
            icon={<Gauge className="w-3.5 h-3.5" />}
            label="Peak Power"
            value={fmtStat(stats.peakPowerKw, 1, "kW")}
            sub={`Avg ${fmtStat(stats.avgPowerKw, 1, "kW")}`}
          />
          <StatCard
            icon={<BatteryCharging className="w-3.5 h-3.5" />}
            label="State of Charge"
            value={
              stats.startSoc != null && stats.endSoc != null
                ? `${stats.startSoc.toFixed(1)}% → ${stats.endSoc.toFixed(1)}%`
                : stats.startSoc != null ? `${stats.startSoc.toFixed(1)}%` : "—"
            }
            sub={
              stats.startSoc != null && stats.endSoc != null
                ? `+${(stats.endSoc - stats.startSoc).toFixed(1)}% charged`
                : undefined
            }
          />
        </motion.div>

        {/* ─── Secondary stats ─────────────────────────────────────────────── */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.08 }}
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4"
        >
          <StatCard
            icon={<Hash className="w-3.5 h-3.5" />}
            label="RFID Tag"
            value={session.idTag}
            sub="Authorization token"
          />
          <StatCard
            icon={<Plug className="w-3.5 h-3.5" />}
            label="Charger"
            value={session.chargePointId}
            sub={session.transactionId != null ? `Transaction #${session.transactionId}` : `Session #${session.id}`}
          />
          <StatCard
            icon={<Activity className="w-3.5 h-3.5" />}
            label="Voltage"
            value={
              stats.startVoltage != null
                ? stats.startVoltage === stats.endVoltage
                  ? `${stats.startVoltage} V`
                  : `${stats.startVoltage} → ${stats.endVoltage} V`
                : "—"
            }
            sub="DC bus voltage"
          />
          <StatCard
            icon={<Thermometer className="w-3.5 h-3.5" />}
            label="Current"
            value={
              stats.startCurrent != null
                ? stats.startCurrent === stats.endCurrent
                  ? `${stats.startCurrent?.toFixed(1)} A`
                  : `${stats.startCurrent?.toFixed(1)} → ${stats.endCurrent?.toFixed(1)} A`
                : "—"
            }
            sub="Charge current"
          />
          <StatCard
            icon={<Thermometer className="w-3.5 h-3.5 text-orange-400" />}
            label="Plug Temp"
            value={
              stats.minTemp != null && stats.maxTemp != null
                ? stats.minTemp === stats.maxTemp
                  ? `${stats.minTemp.toFixed(1)} °C`
                  : `${stats.minTemp.toFixed(1)} – ${stats.maxTemp.toFixed(1)} °C`
                : "—"
            }
            sub={stats.avgTemp != null ? `Avg ${stats.avgTemp.toFixed(1)} °C` : "No temperature data"}
          />
        </motion.div>

        {/* ─── Telemetry graph ─────────────────────────────────────────────── */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.16 }}
          className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur-sm shadow-xl shadow-black/10 p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-base text-foreground">Telemetry Graph</h2>
              <p className="text-xs text-muted-foreground mt-0.5">Elapsed time from session start</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(METRICS) as MetricKey[]).map(k => (
                <MetricToggle
                  key={k}
                  metricKey={k}
                  active={activeMetrics.has(k)}
                  onToggle={() => toggleMetric(k)}
                />
              ))}
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="flex items-center justify-center h-48 text-muted-foreground text-sm">
              No telemetry data recorded for this session
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={320}>
              <ComposedChart data={chartData} margin={{ top: 8, right: hasRightAxis ? 16 : 8, left: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" strokeOpacity={0.4} />
                <XAxis
                  dataKey="elapsedLabel"
                  tick={{ fill: "#94a3b8", fontSize: 11, fontFamily: "monospace" }}
                  axisLine={{ stroke: "#334155" }}
                  tickLine={false}
                  label={{ value: "Elapsed (mm:ss)", position: "insideBottom", offset: -2, fill: "#64748b", fontSize: 11 }}
                />

                {hasLeftAxis && (
                  <YAxis
                    yAxisId="left"
                    orientation="left"
                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                    axisLine={{ stroke: "#334155" }}
                    tickLine={false}
                    width={56}
                    tickFormatter={v => v >= 1000 ? `${(v / 1000).toFixed(0)}M` : String(v.toFixed(0))}
                    label={{ value: activeMetrics.has("power") ? "kW / kWh" : "kWh", angle: -90, position: "insideLeft", offset: 12, fill: "#64748b", fontSize: 11 }}
                  />
                )}

                {hasRightAxis && (
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fill: "#94a3b8", fontSize: 11 }}
                    axisLine={{ stroke: "#334155" }}
                    tickLine={false}
                    width={52}
                    label={{
                      value: [
                        activeMetrics.has("soc")         && "%",
                        activeMetrics.has("voltage")     && "V",
                        activeMetrics.has("current")     && "A",
                        activeMetrics.has("temperature") && "°C",
                      ].filter(Boolean).join(" / "),
                      angle: 90, position: "insideRight", offset: 12, fill: "#64748b", fontSize: 11,
                    }}
                  />
                )}

                <Tooltip content={<ChartTooltip />} />

                {(Object.entries(METRICS) as [MetricKey, typeof METRICS[MetricKey]][]).map(([key, m]) =>
                  activeMetrics.has(key) ? (
                    <Line
                      key={key}
                      yAxisId={m.yAxis}
                      type="monotone"
                      dataKey={key}
                      name={key}
                      stroke={m.color}
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: m.color, strokeWidth: 0 }}
                      activeDot={{ r: 6, strokeWidth: 0 }}
                      connectNulls
                    />
                  ) : null
                )}
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </motion.section>

        {/* ─── Event timeline ───────────────────────────────────────────────── */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.24 }}
          className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur-sm shadow-xl shadow-black/10 overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-border/40">
            <h2 className="font-display font-bold text-base text-foreground">Event Timeline</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{events.length} OCPP messages during session</p>
          </div>

          {events.length === 0 ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
              No events recorded
            </div>
          ) : (
            <div className="relative">
              <div className="absolute left-[3.25rem] top-0 bottom-0 w-px bg-border/30" />
              <ul className="divide-y divide-border/20">
                {events.map((ev, i) => (
                  <li key={ev.id} className="px-6 py-4 flex items-start gap-4 hover:bg-secondary/10 transition-colors">
                    <div className="flex flex-col items-center gap-1 min-w-[2.25rem] pt-0.5">
                      <div className="flex items-center justify-center w-7 h-7 rounded-full bg-card border border-border/50 z-10">
                        {LOG_ICON[ev.action] ?? <Activity className="w-3.5 h-3.5 text-slate-400" />}
                      </div>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-sm font-semibold text-foreground">{ev.action}</span>
                        <span className={cn("text-xs font-medium", LEVEL_STYLE[ev.level] ?? "text-muted-foreground")}>
                          [{ev.level}]
                        </span>
                        <span className={cn(
                          "text-xs px-1.5 py-0.5 rounded font-medium",
                          ev.category === "session" ? "bg-green-500/10 text-green-400" :
                          ev.category === "error"   ? "bg-red-500/10 text-red-400" :
                          "bg-blue-500/10 text-blue-400",
                        )}>{ev.category}</span>
                      </div>
                      <p className="text-sm text-muted-foreground leading-snug">{ev.message}</p>
                      {ev.detail && (
                        <p className="text-xs text-slate-500 font-mono mt-1 break-all">{ev.detail}</p>
                      )}
                    </div>
                    <div className="text-right min-w-max">
                      <div className="text-xs font-mono text-muted-foreground">
                        {format(new Date(ev.occurredAt), "HH:mm:ss")}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {format(new Date(ev.occurredAt), "MMM d")}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </motion.section>

        {/* ─── Raw telemetry table ─────────────────────────────────────────── */}
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.32 }}
          className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur-sm shadow-xl shadow-black/10 overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-border/40">
            <h2 className="font-display font-bold text-base text-foreground">Raw Telemetry</h2>
            <p className="text-xs text-muted-foreground mt-0.5">{detail.telemetry.length} data points recorded</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase bg-secondary/30 text-muted-foreground border-b border-border/30">
                <tr>
                  <th className="px-6 py-3 font-semibold">Time</th>
                  <th className="px-6 py-3 font-semibold">Measurand</th>
                  <th className="px-6 py-3 font-semibold text-right">Value</th>
                  <th className="px-6 py-3 font-semibold">Unit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20">
                {detail.telemetry.map(t => (
                  <tr key={t.id} className="hover:bg-secondary/10 transition-colors">
                    <td className="px-6 py-2.5 font-mono text-xs text-muted-foreground">
                      {format(new Date(t.time), "HH:mm:ss.SSS")}
                    </td>
                    <td className="px-6 py-2.5 text-xs text-foreground">{t.measurand}</td>
                    <td className="px-6 py-2.5 font-mono text-right text-primary font-semibold">
                      {parseFloat(t.value).toLocaleString()}
                    </td>
                    <td className="px-6 py-2.5 text-xs text-muted-foreground">{t.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </motion.section>

      </main>
    </div>
  );
}
