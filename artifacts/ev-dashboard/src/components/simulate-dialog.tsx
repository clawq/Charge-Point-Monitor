import { useState, useEffect, useRef } from "react";
import { Link } from "wouter";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { cn } from "@/lib/utils";
import {
  FlaskConical, CheckCircle2, AlertCircle, Loader2,
  BatteryCharging, ArrowRight, Zap, BatteryFull,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface SimJob {
  id: string;
  status: "pending" | "running" | "done" | "error";
  chargePointId: string;
  tick: number;
  totalTicks: number;
  socPct: number;
  powerKw: number;
  meterWh: number;
  tempC: number;
  log: string[];
  error?: string;
}

interface Preset {
  key: string;
  label: string;
  icon: string;
  description: string;
  defaults: FormState;
}

interface FormState {
  chargePointId: string;
  powerKw: number;
  voltageV: number;
  energyKwh: number;
  batteryCapKwh: number;
  startSoC: number;
  idTag: string;
  vendor: string;
  model: string;
  startTempC: number;
  endTempC: number;
}

// ── Demo chargers ──────────────────────────────────────────────────────────────

const DEMO_CHARGERS = [
  { id: "DEMO-AC-001", label: "Demo AC", sublabel: "7–22 kW AC", icon: "⚡" },
  { id: "DEMO-DC-001", label: "Demo DC", sublabel: "50–350 kW DC", icon: "🔋" },
] as const;

// ── Presets ───────────────────────────────────────────────────────────────────

const PRESETS: Preset[] = [
  {
    key: "ev-car",
    label: "EV Car",
    icon: "🚗",
    description: "7.2 kW AC · 20 kWh · ~18 s",
    defaults: {
      chargePointId: "DEMO-AC-001",
      powerKw: 7.2, voltageV: 230, energyKwh: 20, batteryCapKwh: 50,
      startSoC: 20, idTag: "RFID-SIM-001",
      vendor: "SimVendor", model: "SimModel-EV50",
      startTempC: 24, endTempC: 38,
    },
  },
  {
    key: "dc-fast",
    label: "DC Fast",
    icon: "⚡",
    description: "150 kW DC · 60 kWh · ~18 s",
    defaults: {
      chargePointId: "DEMO-DC-001",
      powerKw: 150, voltageV: 400, energyKwh: 60, batteryCapKwh: 100,
      startSoC: 10, idTag: "RFID-FAST-001",
      vendor: "FastCharge", model: "FC-150DC",
      startTempC: 25, endTempC: 45,
    },
  },
  {
    key: "volvo-a40",
    label: "Volvo A40",
    icon: "🚛",
    description: "350 kW DC · 150 kWh · mining truck",
    defaults: {
      chargePointId: "DEMO-DC-001",
      powerKw: 350, voltageV: 750, energyKwh: 150, batteryCapKwh: 300,
      startSoC: 15, idTag: "RFID-MINING-V40",
      vendor: "Volvo Trucks", model: "A40 Electric",
      startTempC: 28, endTempC: 52,
    },
  },
  {
    key: "custom",
    label: "Custom",
    icon: "🔧",
    description: "Configure all parameters manually",
    defaults: {
      chargePointId: "DEMO-AC-001",
      powerKw: 22, voltageV: 400, energyKwh: 30, batteryCapKwh: 60,
      startSoC: 25, idTag: "RFID-CUSTOM",
      vendor: "CustomVendor", model: "CustomModel",
      startTempC: 24, endTempC: 40,
    },
  },
];

// ── Sub-components ────────────────────────────────────────────────────────────

function StatPill({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className={cn("rounded-xl border px-4 py-3 flex flex-col gap-1", color)}>
      <span className="text-xs text-muted-foreground uppercase tracking-wide font-medium">{label}</span>
      <span className="text-lg font-bold font-mono">{value}</span>
    </div>
  );
}

function ProgressBar({ pct }: { pct: number }) {
  return (
    <div className="w-full h-2 bg-secondary/60 rounded-full overflow-hidden">
      <div
        className="h-full bg-gradient-to-r from-cyan-500 to-primary rounded-full transition-all duration-500"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface SimulateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function SimulateDialog({ open, onOpenChange, onSuccess }: SimulateDialogProps) {
  const [phase, setPhase] = useState<"config" | "running" | "done" | "error">("config");
  const [selectedPreset, setSelectedPreset] = useState<string>("ev-car");
  const [form, setForm] = useState<FormState>(PRESETS[0].defaults);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [job, setJob] = useState<SimJob | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!open) {
      stopPolling();
      setPhase("config");
      setJob(null);
      setErrorMsg("");
    }
  }, [open]);

  useEffect(() => {
    const p = PRESETS.find(p => p.key === selectedPreset);
    if (p) setForm(p.defaults);
  }, [selectedPreset]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm(prev => ({ ...prev, [key]: value }));
  }

  function stopPolling() {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }

  async function startSimulation() {
    setPhase("running");
    setJob(null);
    setErrorMsg("");

    try {
      const body = {
        preset:        selectedPreset,
        chargePointId: form.chargePointId,
        powerKw:       form.powerKw,
        voltageV:      form.voltageV,
        energyKwh:     form.energyKwh,
        batteryCapKwh: form.batteryCapKwh,
        startSoC:      form.startSoC,
        idTag:         form.idTag,
        vendor:        form.vendor,
        model:         form.model,
        startTempC:    form.startTempC,
        endTempC:      form.endTempC,
        ticks:         12,
        tickRealMs:    1500,
      };

      const res = await fetch("/api/v1/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.json() as { error?: string };
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }

      const { jobId } = await res.json() as { jobId: string };

      pollRef.current = setInterval(async () => {
        try {
          const r = await fetch(`/api/v1/simulate/${jobId}`, { credentials: "include" });
          if (!r.ok) return;
          const j = await r.json() as SimJob;
          setJob(j);
          if (j.status === "done") {
            stopPolling();
            setPhase("done");
            onSuccess();
          } else if (j.status === "error") {
            stopPolling();
            setErrorMsg(j.error ?? "Simulation failed");
            setPhase("error");
          }
        } catch {}
      }, 600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  }

  const progressPct = job ? Math.round((job.tick / Math.max(1, job.totalTicks)) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-card/95 backdrop-blur-sm border-border/60">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <FlaskConical className="w-4.5 h-4.5 text-primary" />
            Simulate Charging Session
          </DialogTitle>
        </DialogHeader>

        {/* ── Config phase ──────────────────────────────────────────────────── */}
        {phase === "config" && (
          <div className="space-y-5 pt-1">
            {/* Preset selector */}
            <div className="space-y-2">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Vehicle / Profile</Label>
              <div className="grid grid-cols-2 gap-2">
                {PRESETS.map(p => (
                  <button
                    key={p.key}
                    onClick={() => setSelectedPreset(p.key)}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-all text-sm",
                      selectedPreset === p.key
                        ? "border-primary/60 bg-primary/10 text-foreground"
                        : "border-border/50 bg-secondary/20 text-muted-foreground hover:border-border hover:text-foreground",
                    )}
                  >
                    <div className="flex items-center gap-2 font-semibold mb-0.5">
                      <span className="text-base">{p.icon}</span> {p.label}
                    </div>
                    <p className="text-xs opacity-70 leading-tight">{p.description}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Demo charger selector */}
            <div className="space-y-2">
              <Label className="text-xs uppercase tracking-wide text-muted-foreground font-semibold">Simulate on Charger</Label>
              <div className="grid grid-cols-2 gap-2">
                {DEMO_CHARGERS.map(c => (
                  <button
                    key={c.id}
                    onClick={() => setField("chargePointId", c.id)}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-all",
                      form.chargePointId === c.id
                        ? "border-violet-500/50 bg-violet-500/10 text-foreground"
                        : "border-border/50 bg-secondary/20 text-muted-foreground hover:border-border hover:text-foreground",
                    )}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm mb-0.5">
                      <span className="text-base">{c.icon}</span> {c.label}
                    </div>
                    <p className="text-xs font-mono opacity-60">{c.id}</p>
                    <p className="text-xs opacity-50">{c.sublabel}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Core numeric params */}
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Power (kW)</Label>
                <Input
                  type="number" min={0.1} max={600} step={0.1}
                  value={form.powerKw}
                  onChange={e => setField("powerKw", Number(e.target.value))}
                  className="font-mono text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Energy (kWh)</Label>
                <Input
                  type="number" min={1} max={500}
                  value={form.energyKwh}
                  onChange={e => setField("energyKwh", Number(e.target.value))}
                  className="font-mono text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Start SoC (%)</Label>
                <Input
                  type="number" min={0} max={99}
                  value={form.startSoC}
                  onChange={e => setField("startSoC", Number(e.target.value))}
                  className="font-mono text-sm"
                />
              </div>
            </div>

            {/* Advanced toggle */}
            <button
              onClick={() => setShowAdvanced(v => !v)}
              className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
            >
              <ArrowRight className={cn("w-3 h-3 transition-transform", showAdvanced && "rotate-90")} />
              Advanced parameters
            </button>

            {showAdvanced && (
              <div className="space-y-3 rounded-xl border border-border/40 bg-secondary/10 p-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Voltage (V)</Label>
                    <Input type="number" value={form.voltageV} onChange={e => setField("voltageV", Number(e.target.value))} className="font-mono text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Battery cap (kWh)</Label>
                    <Input type="number" value={form.batteryCapKwh} onChange={e => setField("batteryCapKwh", Number(e.target.value))} className="font-mono text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Plug temp start (°C)</Label>
                    <Input type="number" value={form.startTempC} onChange={e => setField("startTempC", Number(e.target.value))} className="font-mono text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Plug temp end (°C)</Label>
                    <Input type="number" value={form.endTempC} onChange={e => setField("endTempC", Number(e.target.value))} className="font-mono text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Vendor</Label>
                    <Input value={form.vendor} onChange={e => setField("vendor", e.target.value)} className="text-sm" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Model</Label>
                    <Input value={form.model} onChange={e => setField("model", e.target.value)} className="text-sm" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">RFID / ID Tag</Label>
                  <Input value={form.idTag} onChange={e => setField("idTag", e.target.value)} className="font-mono text-sm" />
                </div>
              </div>
            )}

            <Button onClick={startSimulation} className="w-full gap-2">
              <FlaskConical className="w-4 h-4" />
              Start Simulation
            </Button>
          </div>
        )}

        {/* ── Running phase ─────────────────────────────────────────────────── */}
        {phase === "running" && (
          <div className="space-y-5 pt-1">
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-primary animate-spin flex-shrink-0" />
              <div>
                <p className="text-sm font-semibold text-foreground">
                  Simulating <span className="text-violet-400 font-mono">{form.chargePointId}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {job ? `Tick ${job.tick} / ${job.totalTicks}` : "Connecting to OCPP server…"}
                </p>
              </div>
            </div>

            <ProgressBar pct={progressPct} />

            {job && (
              <div className="grid grid-cols-2 gap-2">
                <StatPill label="State of Charge" value={`${job.socPct.toFixed(1)}%`} color="border-green-500/20 bg-green-500/5" />
                <StatPill label="Power" value={`${job.powerKw.toFixed(1)} kW`} color="border-cyan-500/20 bg-cyan-500/5" />
                <StatPill label="Energy delivered" value={`${(job.meterWh / 1000).toFixed(1)} kWh`} color="border-violet-500/20 bg-violet-500/5" />
                <StatPill label="Plug temp" value={`${job.tempC.toFixed(1)} °C`} color="border-orange-500/20 bg-orange-500/5" />
              </div>
            )}

            {job?.log && job.log.length > 0 && (
              <div className="rounded-xl bg-background/60 border border-border/30 p-3 font-mono text-xs text-muted-foreground space-y-0.5 max-h-28 overflow-y-auto">
                {job.log.slice(-6).map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Done phase ────────────────────────────────────────────────────── */}
        {phase === "done" && job && (
          <div className="space-y-5 pt-1 text-center">
            <div className="flex flex-col items-center gap-2">
              <div className="w-14 h-14 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7 text-green-400" />
              </div>
              <div>
                <p className="font-bold text-base text-foreground">Simulation complete!</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {form.energyKwh.toFixed(1)} kWh delivered to{" "}
                  <span className="font-mono text-violet-400">{form.chargePointId}</span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-left">
              <StatPill label="Final SoC" value={`${job.socPct.toFixed(1)}%`} color="border-green-500/20 bg-green-500/5" />
              <StatPill label="Peak power" value={`${form.powerKw} kW`} color="border-cyan-500/20 bg-cyan-500/5" />
              <StatPill label="Peak plug temp" value={`${job.tempC.toFixed(1)} °C`} color="border-orange-500/20 bg-orange-500/5" />
              <StatPill label="OCPP ticks" value={`${job.totalTicks}`} color="border-border/50 bg-secondary/20" />
            </div>

            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => { setPhase("config"); setJob(null); }}>
                Run another
              </Button>
              <Link href="/" className="flex-1">
                <Button className="w-full gap-2" onClick={() => onOpenChange(false)}>
                  <BatteryCharging className="w-4 h-4" />
                  View sessions
                </Button>
              </Link>
            </div>
          </div>
        )}

        {/* ── Error phase ───────────────────────────────────────────────────── */}
        {phase === "error" && (
          <div className="space-y-5 pt-1 text-center">
            <div className="flex flex-col items-center gap-2">
              <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center">
                <AlertCircle className="w-7 h-7 text-red-400" />
              </div>
              <div>
                <p className="font-bold text-base text-foreground">Simulation failed</p>
                <p className="text-xs text-muted-foreground mt-0.5 max-w-xs mx-auto">{errorMsg}</p>
              </div>
            </div>
            <Button variant="outline" className="w-full" onClick={() => { setPhase("config"); setJob(null); }}>
              Try again
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
