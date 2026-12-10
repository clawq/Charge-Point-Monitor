import { useState, useEffect, useMemo, useLayoutEffect, useRef } from "react";
import { Link, useParams } from "wouter";
import { motion } from "framer-motion";
import { format, formatDistanceToNow } from "date-fns";
import {
  ArrowLeft, CheckCircle2, AlertCircle, Clock, Wifi,
  Zap, BatteryCharging, Activity, Thermometer, Gauge,
  RefreshCw, Hash, Calendar, Server, Cpu, Info,
  AlertTriangle, LogOut,
} from "lucide-react";
import * as am5 from "@amcharts/amcharts5";
import * as am5xy from "@amcharts/amcharts5/xy";
import am5themes_Animated from "@amcharts/amcharts5/themes/Animated";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn, getStatusTheme } from "@/lib/utils";
import { useAuth } from "@/context/auth";
import vceLogo from "@assets/Gemini_Generated_Image_z1v82cz1v82cz1v8_1773834501500.png";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Charger {
  id: string;
  status: string;
  lastSeen: string | null;
  errorCode: string | null;
  vendor: string | null;
  model: string | null;
  firmwareVersion: string | null;
  createdAt: string;
  locationId: number | null;
}

interface Session {
  id: number;
  chargePointId: string;
  transactionId: number | null;
  idTag: string | null;
  startTime: string | null;
  endTime: string | null;
  status: string;
  meterStart: number;
  meterStop: number | null;
  createdAt: string;
}

interface Telemetry {
  id: number;
  chargePointId: string;
  measurand: string;
  value: number;
  unit: string | null;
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

interface Stats {
  totalSessions: number;
  activeSessions: number;
  completedSessions: number;
  totalEnergyKwh: number;
  avgDurationSeconds: number | null;
  avgEnergyKwh: number | null;
}

interface ChargerDetailData {
  charger: Charger;
  sessions: Session[];
  telemetry: Telemetry[];
  logs: OcppLog[];
  stats: Stats;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDuration(seconds: number | null): string {
  if (seconds == null) return "—";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function sessionDuration(s: Session): number | null {
  if (!s.startTime) return null;
  const end = s.endTime ? new Date(s.endTime) : (s.status === "Active" ? new Date() : null);
  if (!end) return null;
  return Math.round((end.getTime() - new Date(s.startTime).getTime()) / 1000);
}

function sessionEnergyKwh(s: Session): number | null {
  if (s.meterStop == null) return null;
  return (s.meterStop - s.meterStart) / 1000;
}

// Build sessions-per-day data for the last 30 days
function buildSessionsByDay(sessions: Session[]) {
  const days: Record<string, { date: string; completed: number; active: number; total: number }> = {};
  const now = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = format(d, "MM/dd");
    days[key] = { date: key, completed: 0, active: 0, total: 0 };
  }
  for (const s of sessions) {
    if (!s.startTime) continue;
    const key = format(new Date(s.startTime), "MM/dd");
    if (days[key]) {
      days[key].total++;
      if (s.status === "Active") days[key].active++;
      else days[key].completed++;
    }
  }
  return Object.values(days);
}

// Build energy-per-day data for the last 30 days
function buildEnergyByDay(sessions: Session[]) {
  const days: Record<string, { date: string; energyKwh: number }> = {};
  const now = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = format(d, "MM/dd");
    days[key] = { date: key, energyKwh: 0 };
  }
  for (const s of sessions) {
    if (!s.startTime || s.meterStop == null) continue;
    const key = format(new Date(s.startTime), "MM/dd");
    if (days[key]) {
      days[key].energyKwh += (s.meterStop - s.meterStart) / 1000;
    }
  }
  return Object.values(days).map(d => ({ ...d, energyKwh: Math.round(d.energyKwh * 10) / 10 }));
}

// Latest value for each measurand
function latestTelemetry(telemetry: Telemetry[]) {
  const latest: Record<string, Telemetry> = {};
  for (const t of [...telemetry].reverse()) {
    latest[t.measurand] = t;
  }
  return latest;
}

// ─── Log level badge ──────────────────────────────────────────────────────────

function LevelBadge({ level }: { level: string }) {
  const map: Record<string, string> = {
    info: "bg-info/10 text-info border-info/20",
    warn: "bg-warning/10 text-warning border-warning/20",
    error: "bg-destructive/10 text-destructive border-destructive/20",
  };
  return (
    <span className={cn("px-1.5 py-0.5 rounded text-xs font-semibold border uppercase tracking-wide", map[level] ?? map.info)}>
      {level}
    </span>
  );
}

// ─── amCharts 5 — Sessions per day (area) ────────────────────────────────────

function SessionsByDayChart({ data }: { data: { date: string; completed: number; active: number }[] }) {
  const divRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!divRef.current) return;

    const root = am5.Root.new(divRef.current);
    root.setThemes([am5themes_Animated.new(root)]);

    // Transparent background
    root.container.setAll({ background: am5.Rectangle.new(root, { fillOpacity: 0 }) });

    const chart = root.container.children.push(
      am5xy.XYChart.new(root, {
        panX: false, panY: false,
        wheelX: "none", wheelY: "none",
        paddingLeft: 0, paddingRight: 10,
        paddingTop: 5, paddingBottom: 0,
      })
    );
    chart.get("background")?.setAll({ fillOpacity: 0 });

    // X axis
    const xRenderer = am5xy.AxisRendererX.new(root, { minGridDistance: 50 });
    xRenderer.labels.template.setAll({ fill: am5.color(0x6b7280), fontSize: 11 });
    xRenderer.grid.template.setAll({ stroke: am5.color(0x2d3748), strokeOpacity: 0.5, strokeDasharray: [3, 3] });
    xRenderer.ticks.template.setAll({ visible: false });

    const xAxis = chart.xAxes.push(
      am5xy.CategoryAxis.new(root, { categoryField: "date", renderer: xRenderer })
    );
    xAxis.get("background")?.setAll({ fillOpacity: 0 });

    // Y axis
    const yRenderer = am5xy.AxisRendererY.new(root, { opposite: false });
    yRenderer.labels.template.setAll({ fill: am5.color(0x6b7280), fontSize: 11 });
    yRenderer.grid.template.setAll({ stroke: am5.color(0x2d3748), strokeOpacity: 0.5, strokeDasharray: [3, 3] });
    yRenderer.ticks.template.setAll({ visible: false });

    const yAxis = chart.yAxes.push(
      am5xy.ValueAxis.new(root, { min: 0, strictMinMax: true, renderer: yRenderer })
    );

    function makeSeries(name: string, field: string, color: number) {
      const tooltip = am5.Tooltip.new(root, {
        labelText: `[bold]{name}[/]\n{categoryX}: [bold]{valueY}[/]`,
      });
      tooltip.get("background")?.setAll({
        fill: am5.color(0x1e2533), stroke: am5.color(0x374151), strokeWidth: 1,
      });
      tooltip.label.setAll({ fill: am5.color(0xe5e7eb), fontSize: 12 });

      const series = chart.series.push(
        am5xy.SmoothedXLineSeries.new(root, {
          name,
          xAxis, yAxis,
          valueYField: field,
          categoryXField: "date",
          stroke: am5.color(color),
          fill: am5.color(color),
          tooltip,
        })
      );
      series.fills.template.setAll({ fillOpacity: 0.15, visible: true });
      series.strokes.template.setAll({ strokeWidth: 2 });
      series.data.setAll(data);
      series.appear(800);
      return series;
    }

    const s1 = makeSeries("Completed", "completed", 0xf5b318); // VCE gold
    const s2 = makeSeries("Active",    "active",    0x3b82f6); // blue

    xAxis.data.setAll(data);

    // Cursor
    chart.set("cursor", am5xy.XYCursor.new(root, {
      behavior: "none",
      xAxis,
    }));
    chart.get("cursor")?.lineY.setAll({ visible: false });
    chart.get("cursor")?.lineX.setAll({ stroke: am5.color(0x6b7280), strokeDasharray: [4, 4] });

    // Legend
    const legend = chart.children.push(
      am5.Legend.new(root, { centerX: am5.p50, x: am5.p50, paddingTop: 8 })
    );
    legend.labels.template.setAll({ fill: am5.color(0x9ca3af), fontSize: 12 });
    legend.markers.template.setAll({ width: 12, height: 12 });
    legend.data.setAll([s1, s2]);

    chart.appear(800, 100);

    return () => root.dispose();
  }, [JSON.stringify(data)]);

  return <div ref={divRef} style={{ width: "100%", height: "240px" }} />;
}

// ─── amCharts 5 — Energy per day (column) ────────────────────────────────────

function EnergyByDayChart({ data }: { data: { date: string; energyKwh: number }[] }) {
  const divRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!divRef.current) return;

    const root = am5.Root.new(divRef.current);
    root.setThemes([am5themes_Animated.new(root)]);

    root.container.setAll({ background: am5.Rectangle.new(root, { fillOpacity: 0 }) });

    const chart = root.container.children.push(
      am5xy.XYChart.new(root, {
        panX: false, panY: false,
        wheelX: "none", wheelY: "none",
        paddingLeft: 0, paddingRight: 10,
        paddingTop: 5, paddingBottom: 0,
      })
    );
    chart.get("background")?.setAll({ fillOpacity: 0 });

    const xRenderer = am5xy.AxisRendererX.new(root, { minGridDistance: 50 });
    xRenderer.labels.template.setAll({ fill: am5.color(0x6b7280), fontSize: 11 });
    xRenderer.grid.template.setAll({ stroke: am5.color(0x2d3748), strokeOpacity: 0.5, strokeDasharray: [3, 3] });
    xRenderer.ticks.template.setAll({ visible: false });

    const xAxis = chart.xAxes.push(
      am5xy.CategoryAxis.new(root, { categoryField: "date", renderer: xRenderer })
    );

    const yRenderer = am5xy.AxisRendererY.new(root, {});
    yRenderer.labels.template.setAll({ fill: am5.color(0x6b7280), fontSize: 11 });
    yRenderer.grid.template.setAll({ stroke: am5.color(0x2d3748), strokeOpacity: 0.5, strokeDasharray: [3, 3] });
    yRenderer.ticks.template.setAll({ visible: false });

    const yAxis = chart.yAxes.push(
      am5xy.ValueAxis.new(root, { min: 0, strictMinMax: true, renderer: yRenderer })
    );

    const tooltip = am5.Tooltip.new(root, {
      labelText: "{categoryX}: [bold]{valueY} kWh[/]",
    });
    tooltip.get("background")?.setAll({
      fill: am5.color(0x1e2533), stroke: am5.color(0x374151), strokeWidth: 1,
    });
    tooltip.label.setAll({ fill: am5.color(0xe5e7eb), fontSize: 12 });

    const series = chart.series.push(
      am5xy.ColumnSeries.new(root, {
        name: "Energy",
        xAxis, yAxis,
        valueYField: "energyKwh",
        categoryXField: "date",
        fill: am5.color(0xf5b318),
        stroke: am5.color(0xf5b318),
        tooltip,
      })
    );
    series.columns.template.setAll({
      cornerRadiusTL: 3, cornerRadiusTR: 3,
      fillOpacity: 0.85,
      strokeOpacity: 0,
    });
    series.data.setAll(data);
    series.appear(800);

    xAxis.data.setAll(data);

    chart.set("cursor", am5xy.XYCursor.new(root, { behavior: "none", xAxis }));
    chart.get("cursor")?.lineY.setAll({ visible: false });
    chart.get("cursor")?.lineX.setAll({ stroke: am5.color(0x6b7280), strokeDasharray: [4, 4] });

    chart.appear(800, 100);

    return () => root.dispose();
  }, [JSON.stringify(data)]);

  return <div ref={divRef} style={{ width: "100%", height: "240px" }} />;
}

// ─── Main page ────────────────────────────────────────────────────────────────

export function ChargerDetail() {
  const { id } = useParams<{ id: string }>();
  const { logout } = useAuth();
  const [data, setData] = useState<ChargerDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  async function load(showSpinner = false) {
    if (showSpinner) setRefreshing(true);
    try {
      const res = await fetch(`/api/v1/chargers/${encodeURIComponent(id!)}`, { credentials: "include" });
      if (!res.ok) throw new Error(await res.text());
      setData(await res.json() as ChargerDetailData);
      setError(null);
    } catch (e: any) {
      setError(e.message ?? "Failed to load");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }

  useEffect(() => {
    load();
    const iv = setInterval(() => load(), 10_000);
    return () => clearInterval(iv);
  }, [id]);

  const sessionsByDay = useMemo(() => data ? buildSessionsByDay(data.sessions) : [], [data?.sessions]);
  const energyByDay = useMemo(() => data ? buildEnergyByDay(data.sessions) : [], [data?.sessions]);
  const live = useMemo(() => data ? latestTelemetry(data.telemetry) : {}, [data?.telemetry]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
          <p className="text-muted-foreground text-sm">Loading charger data…</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <AlertCircle className="w-12 h-12 text-destructive mx-auto" />
          <p className="text-foreground font-medium">Failed to load charger</p>
          <p className="text-muted-foreground text-sm">{error}</p>
          <Link href="/"><Button variant="outline" size="sm"><ArrowLeft className="w-3.5 h-3.5 mr-1.5" />Back to Dashboard</Button></Link>
        </div>
      </div>
    );
  }

  const { charger, sessions, logs, stats } = data;
  const theme = getStatusTheme(charger.status);
  const isOnline = charger.lastSeen
    ? (new Date().getTime() - new Date(charger.lastSeen).getTime()) < 5 * 60 * 1000
    : false;

  const powerKw = live["Power.Active.Import"] ? parseFloat(String(live["Power.Active.Import"].value)) / 1000 : null;
  const voltage = live["Voltage"] ? parseFloat(String(live["Voltage"].value)) : null;
  const current = live["Current.Import"] ? parseFloat(String(live["Current.Import"].value)) : null;
  const soc = live["SoC"] ? parseFloat(String(live["SoC"].value)) : null;
  const temp = live["Temperature"] ? parseFloat(String(live["Temperature"].value)) : null;
  const energyReg = live["Energy.Active.Import.Register"] ? parseFloat(String(live["Energy.Active.Import.Register"].value)) / 1000 : null;

  return (
    <div className="min-h-screen bg-background pb-20">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border/50 bg-background/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/">
              <button className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
                <ArrowLeft className="w-4 h-4" />
                Dashboard
              </button>
            </Link>
            <span className="text-border/60 select-none">|</span>
            <div className="flex items-center gap-3">
              <div className="bg-white rounded-xl p-1 shadow-md shadow-primary/20">
                <img src={vceLogo} alt="VCE Logo" className="h-7 w-auto" />
              </div>
              <div className="flex items-center gap-3">
                <h1 className="font-display font-bold text-xl tracking-tight text-foreground">{charger.id}</h1>
                <div className={cn("px-2.5 py-1 rounded-full text-xs font-semibold border flex items-center gap-1.5", theme.badge)}>
                  <span className={cn("w-1.5 h-1.5 rounded-full", theme.dot)} />
                  {charger.status}
                </div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground bg-secondary/50 px-3 py-1.5 rounded-full border border-border/50">
              <span className={cn("w-1.5 h-1.5 rounded-full", isOnline ? "bg-success animate-pulse" : "bg-muted-foreground")} />
              {isOnline ? "Online" : "Offline"}
            </div>
            <Button size="sm" variant="outline" onClick={() => load(true)} disabled={refreshing} className="rounded-full border-border/50 gap-1.5">
              <RefreshCw className={cn("w-3.5 h-3.5", refreshing && "animate-spin")} />
              Refresh
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void logout()} className="rounded-full gap-1.5 text-muted-foreground hover:text-foreground">
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8 space-y-8">

        {/* Info Grid */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="grid grid-cols-1 lg:grid-cols-3 gap-6"
        >
          {/* Charger Details */}
          <Card className="border-border/50 bg-card/60 backdrop-blur-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                <Server className="w-4 h-4 text-primary" />
                Charger Details
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {[
                { label: "Charge Point ID", value: charger.id, icon: Hash },
                { label: "Vendor", value: charger.vendor ?? "—", icon: Info },
                { label: "Model", value: charger.model ?? "—", icon: Cpu },
                { label: "Firmware", value: charger.firmwareVersion ?? "—", icon: Server },
                { label: "Error State", value: (charger.errorCode === "NoError" || !charger.errorCode) ? "No Error" : charger.errorCode, icon: AlertCircle, ok: !charger.errorCode || charger.errorCode === "NoError" },
                { label: "Registered", value: charger.createdAt ? format(new Date(charger.createdAt), "dd MMM yyyy") : "—", icon: Calendar },
                { label: "Last Seen", value: charger.lastSeen ? formatDistanceToNow(new Date(charger.lastSeen), { addSuffix: true }) : "Never", icon: Clock },
              ].map(({ label, value, icon: Icon, ok }) => (
                <div key={label} className="flex items-start justify-between gap-4 text-sm">
                  <span className="text-muted-foreground flex items-center gap-1.5 shrink-0 min-w-0">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    {label}
                  </span>
                  <span className={cn("font-medium text-right break-all", ok === false ? "text-destructive" : ok === true ? "text-success" : "text-foreground")}>
                    {value}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Session Summary */}
          <Card className="border-border/50 bg-card/60 backdrop-blur-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                <BatteryCharging className="w-4 h-4 text-primary" />
                Session Summary
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: "Total", value: stats.totalSessions, color: "text-foreground" },
                  { label: "Active", value: stats.activeSessions, color: "text-info" },
                  { label: "Done", value: stats.completedSessions, color: "text-success" },
                ].map(({ label, value, color }) => (
                  <div key={label} className="bg-secondary/40 rounded-xl p-3 text-center">
                    <p className={cn("text-2xl font-bold font-display", color)}>{value}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">{label}</p>
                  </div>
                ))}
              </div>
              <div className="space-y-3 pt-1">
                {[
                  { label: "Total Energy", value: `${stats.totalEnergyKwh.toFixed(2)} kWh`, icon: Zap },
                  { label: "Avg Duration", value: fmtDuration(stats.avgDurationSeconds), icon: Clock },
                  { label: "Avg Energy", value: stats.avgEnergyKwh != null ? `${stats.avgEnergyKwh.toFixed(2)} kWh` : "—", icon: BatteryCharging },
                ].map(({ label, value, icon: Icon }) => (
                  <div key={label} className="flex items-center justify-between text-sm border-t border-border/30 pt-3">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <Icon className="w-3.5 h-3.5 text-primary" />
                      {label}
                    </span>
                    <span className="font-semibold text-foreground">{value}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Live Readings */}
          <Card className={cn("border-border/50 bg-card/60 backdrop-blur-sm", stats.activeSessions > 0 && "border-primary/30")}>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                <Activity className={cn("w-4 h-4", stats.activeSessions > 0 ? "text-primary animate-pulse" : "text-muted-foreground")} />
                Live Readings
                {stats.activeSessions > 0 && (
                  <span className="ml-auto px-2 py-0.5 rounded-full bg-primary/10 text-primary text-xs border border-primary/20 font-semibold">
                    Charging
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {Object.keys(live).length === 0 ? (
                <div className="py-8 text-center text-muted-foreground text-sm flex flex-col items-center gap-2">
                  <Activity className="w-8 h-8 opacity-30" />
                  <p>No live data yet</p>
                  <p className="text-xs opacity-70">Connect a charger and start a session</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {[
                    { label: "Power", value: powerKw != null ? `${powerKw.toFixed(2)} kW` : null, icon: Zap, color: "text-primary" },
                    { label: "Voltage", value: voltage != null ? `${voltage.toFixed(0)} V` : null, icon: Gauge, color: "text-info" },
                    { label: "Current", value: current != null ? `${current.toFixed(1)} A` : null, icon: Activity, color: "text-warning" },
                    { label: "State of Charge", value: soc != null ? `${soc.toFixed(0)} %` : null, icon: BatteryCharging, color: "text-success" },
                    { label: "Temperature", value: temp != null ? `${temp.toFixed(1)} °C` : null, icon: Thermometer, color: "text-destructive" },
                    { label: "Session Energy", value: energyReg != null ? `${energyReg.toFixed(2)} kWh` : null, icon: Zap, color: "text-primary" },
                  ].filter(r => r.value != null).map(({ label, value, icon: Icon, color }) => (
                    <div key={label} className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground flex items-center gap-2">
                        <Icon className={cn("w-3.5 h-3.5", color)} />
                        {label}
                      </span>
                      <span className={cn("font-semibold font-mono tabular-nums", color)}>{value}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </motion.div>

        {/* Tabs */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
        >
          <Tabs defaultValue="sessions">
            <TabsList className="bg-secondary/50 border border-border/50 rounded-xl p-1 mb-6">
              <TabsTrigger value="sessions" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                Charging Sessions
                {stats.totalSessions > 0 && (
                  <span className="ml-1.5 text-xs opacity-70">({stats.totalSessions})</span>
                )}
              </TabsTrigger>
              <TabsTrigger value="logs" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                Status Logs
                {logs.length > 0 && (
                  <span className="ml-1.5 text-xs opacity-70">({logs.length})</span>
                )}
              </TabsTrigger>
              <TabsTrigger value="statistics" className="rounded-lg data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                Statistics
              </TabsTrigger>
            </TabsList>

            {/* Sessions Tab */}
            <TabsContent value="sessions">
              {sessions.length === 0 ? (
                <div className="py-16 text-center text-muted-foreground flex flex-col items-center gap-3">
                  <BatteryCharging className="w-12 h-12 opacity-20" />
                  <p className="font-medium">No sessions recorded yet</p>
                  <p className="text-sm opacity-70">Sessions will appear here once a vehicle connects and charges</p>
                </div>
              ) : (
                <Card className="border-border/50 bg-card/60">
                  <ScrollArea className="h-[520px]">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border/50 bg-secondary/30">
                          {["Session", "Start Time", "Duration", "Energy", "RFID Tag", "Status"].map(h => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {sessions.map((s, i) => {
                          const dur = sessionDuration(s);
                          const energy = sessionEnergyKwh(s);
                          return (
                            <tr key={s.id} className={cn("border-b border-border/30 hover:bg-secondary/20 transition-colors",
                              i % 2 === 0 ? "bg-transparent" : "bg-secondary/10")}>
                              <td className="px-4 py-3">
                                <div>
                                  <Link href={`/sessions/${s.id}`}>
                                    <span className="font-mono text-xs text-primary hover:text-primary/80 hover:underline cursor-pointer font-semibold">
                                      #{s.id}
                                    </span>
                                  </Link>
                                  {s.transactionId != null && (
                                    <div className="text-xs text-muted-foreground">txn {s.transactionId}</div>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-foreground/80">
                                {s.startTime ? format(new Date(s.startTime), "dd MMM HH:mm:ss") : "—"}
                              </td>
                              <td className="px-4 py-3 tabular-nums">
                                {fmtDuration(dur)}
                              </td>
                              <td className="px-4 py-3 tabular-nums font-medium">
                                {energy != null ? (
                                  <span className="flex items-center gap-1">
                                    <Zap className="w-3 h-3 text-primary" />
                                    {energy.toFixed(2)} kWh
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <span className="font-mono text-xs bg-secondary/60 px-2 py-0.5 rounded-md text-foreground/80">
                                  {s.idTag ?? "—"}
                                </span>
                              </td>
                              <td className="px-4 py-3">
                                <span className={cn("px-2 py-0.5 rounded-full text-xs font-semibold border",
                                  s.status === "Active"
                                    ? "bg-info/10 text-info border-info/20"
                                    : s.status === "Completed"
                                    ? "bg-success/10 text-success border-success/20"
                                    : "bg-muted/30 text-muted-foreground border-border/30"
                                )}>
                                  {s.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* Logs Tab */}
            <TabsContent value="logs">
              {logs.length === 0 ? (
                <div className="py-16 text-center text-muted-foreground flex flex-col items-center gap-3">
                  <Activity className="w-12 h-12 opacity-20" />
                  <p className="font-medium">No logs recorded yet</p>
                  <p className="text-sm opacity-70">OCPP events for this charger will appear here</p>
                </div>
              ) : (
                <Card className="border-border/50 bg-card/60">
                  <ScrollArea className="h-[520px]">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border/50 bg-secondary/30">
                          {["Time", "Action", "Level", "Message"].map(h => (
                            <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {logs.map((log, i) => (
                          <tr key={log.id} className={cn("border-b border-border/30 hover:bg-secondary/20 transition-colors",
                            i % 2 === 0 ? "bg-transparent" : "bg-secondary/10")}>
                            <td className="px-4 py-3 font-mono text-xs text-muted-foreground whitespace-nowrap">
                              {format(new Date(log.occurredAt), "dd MMM HH:mm:ss")}
                            </td>
                            <td className="px-4 py-3">
                              <span className="font-mono text-xs font-semibold text-foreground/90 bg-secondary/60 px-2 py-0.5 rounded-md">
                                {log.action}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <LevelBadge level={log.level} />
                            </td>
                            <td className="px-4 py-3 text-xs text-foreground/80">
                              <div>{log.message}</div>
                              {log.detail && (
                                <div className="text-muted-foreground mt-0.5 text-xs line-clamp-2 font-mono">{log.detail}</div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </ScrollArea>
                </Card>
              )}
            </TabsContent>

            {/* Statistics Tab */}
            <TabsContent value="statistics" className="space-y-6">
              {/* Summary row */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {[
                  { label: "Total Energy", value: `${stats.totalEnergyKwh.toFixed(1)} kWh`, icon: Zap },
                  { label: "Total Sessions", value: String(stats.totalSessions), icon: BatteryCharging },
                  { label: "Avg Duration", value: fmtDuration(stats.avgDurationSeconds), icon: Clock },
                  { label: "Avg Energy/Session", value: stats.avgEnergyKwh != null ? `${stats.avgEnergyKwh.toFixed(1)} kWh` : "—", icon: Gauge },
                  { label: "Active Now", value: String(stats.activeSessions), icon: Activity },
                ].map(({ label, value, icon: Icon }) => (
                  <Card key={label} className="border-border/50 bg-card/60 backdrop-blur-sm">
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-primary" />
                      </div>
                      <div>
                        <p className="text-lg font-bold font-display text-foreground">{value}</p>
                        <p className="text-xs text-muted-foreground">{label}</p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Sessions per day chart */}
              <Card className="border-border/50 bg-card/60 backdrop-blur-sm">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                    Sessions per Day — Last 30 Days
                  </CardTitle>
                </CardHeader>
                <CardContent className="pr-2">
                  <SessionsByDayChart data={sessionsByDay} />
                </CardContent>
              </Card>

              {/* Energy per day chart */}
              <Card className="border-border/50 bg-card/60 backdrop-blur-sm">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                    Energy Delivered per Day — Last 30 Days (kWh)
                  </CardTitle>
                </CardHeader>
                <CardContent className="pr-2">
                  <EnergyByDayChart data={energyByDay} />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </motion.div>
      </main>
    </div>
  );
}
