import { useState } from "react";
import { Loader2, Trash2, Battery, BatteryCharging, Zap, Thermometer, Gauge, Wifi, WifiOff } from "lucide-react";
import { Card, CardContent } from "./ui/card";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "./ui/alert-dialog";

export interface BessLiveState {
  bessId: number;
  connected: boolean;
  lastMessageAt: string | null;
  socPercent: number | null;
  powerKw: number | null;
  voltageV: number | null;
  currentA: number | null;
  temperatureC: number | null;
  status: string | null;
}

export interface BessSystemWithLive {
  id: number;
  name: string;
  host: string;
  port: number;
  unitId: number;
  capacityKwh: number | null;
  live: BessLiveState | null;
  createdAt: string;
}

interface BessCardProps {
  system: BessSystemWithLive;
  onDelete?: () => void;
}

function SocArc({ soc }: { soc: number | null }) {
  const size = 88;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const arcFraction = 0.75;
  const arcLen = circumference * arcFraction;
  const dashOffset = arcLen - (arcLen * (Math.max(0, Math.min(100, soc ?? 0)) / 100));
  const rotation = 135;

  const color = soc == null ? "#6b7280"
    : soc > 60 ? "#22c55e"
    : soc > 25 ? "#f59e0b"
    : "#ef4444";

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="rotate-0">
        <circle
          cx={cx} cy={cy} r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeDasharray={`${arcLen} ${circumference - arcLen}`}
          strokeDashoffset={0}
          strokeLinecap="round"
          className="text-secondary"
          transform={`rotate(${rotation} ${cx} ${cy})`}
        />
        <circle
          cx={cx} cy={cy} r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${arcLen} ${circumference - arcLen}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          className="transition-all duration-700"
          style={{ filter: `drop-shadow(0 0 4px ${color})` }}
          transform={`rotate(${rotation} ${cx} ${cy})`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-bold text-foreground leading-none">
          {soc != null ? `${Math.round(soc)}%` : "—"}
        </span>
        <span className="text-[10px] text-muted-foreground uppercase tracking-wide mt-0.5">SOC</span>
      </div>
    </div>
  );
}

function PowerBar({ powerKw }: { powerKw: number | null }) {
  const abs = Math.abs(powerKw ?? 0);
  const isCharging = (powerKw ?? 0) > 0.1;
  const isDischarging = (powerKw ?? 0) < -0.1;
  const color = isCharging ? "text-green-400" : isDischarging ? "text-amber-400" : "text-muted-foreground";
  const label = isCharging ? "Charging" : isDischarging ? "Discharging" : "Idle";
  const Icon = isCharging ? BatteryCharging : isDischarging ? Zap : Battery;

  return (
    <div className="flex items-center gap-2">
      <Icon className={cn("w-4 h-4 shrink-0", color)} />
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline justify-between gap-1 mb-1">
          <span className={cn("text-sm font-bold", color)}>
            {powerKw != null ? `${abs.toFixed(1)} kW` : "—"}
          </span>
          <span className={cn("text-xs font-medium", color)}>{label}</span>
        </div>
        <div className="h-1.5 rounded-full bg-secondary overflow-hidden">
          <motion.div
            className={cn("h-full rounded-full", isCharging ? "bg-green-400" : isDischarging ? "bg-amber-400" : "bg-secondary")}
            initial={{ width: 0 }}
            animate={{ width: powerKw != null ? `${Math.min(100, (abs / 50) * 100)}%` : "0%" }}
            transition={{ duration: 0.6, ease: "easeOut" }}
          />
        </div>
      </div>
    </div>
  );
}

export function BessCard({ system, onDelete }: BessCardProps) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { live } = system;
  const connected = live?.connected ?? false;

  async function handleDelete() {
    setDeleting(true);
    try {
      await fetch(`/api/v1/bess/${system.id}`, { method: "DELETE", credentials: "include" });
      onDelete?.();
    } finally {
      setDeleting(false);
      setDeleteOpen(false);
    }
  }

  return (
    <>
      <motion.div
        whileHover={{ y: -2 }}
        variants={{
          hidden: { opacity: 0, y: 20 },
          visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
        }}
      >
        <Card className={cn(
          "relative transition-all duration-300 border-border/50 overflow-hidden",
          connected ? "border-green-500/30 shadow-[0_0_15px_rgba(34,197,94,0.08)]" : "border-border/50"
        )}>
          <div className={cn("absolute top-0 left-0 w-1 h-full", connected ? "bg-green-500" : "bg-muted-foreground")} />

          <CardContent className="p-5 pb-0">
            {/* Header */}
            <div className="flex items-start justify-between mb-4 pl-1">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base text-foreground truncate">{system.name}</h3>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">
                  Modbus TCP · {system.host}:{system.port} · Unit {system.unitId}
                </p>
              </div>
              <div className={cn(
                "px-2 py-1 rounded-full text-xs font-semibold border flex items-center gap-1.5 shrink-0 ml-2",
                connected
                  ? "bg-green-500/10 border-green-500/30 text-green-400"
                  : "bg-secondary/50 border-border/50 text-muted-foreground"
              )}>
                {connected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {connected ? "Connected" : "Offline"}
              </div>
            </div>

            {/* SOC + Power */}
            <div className="flex items-center gap-4 mb-5 pl-1">
              <SocArc soc={live?.socPercent ?? null} />
              <div className="flex-1 min-w-0 space-y-3">
                <PowerBar powerKw={live?.powerKw ?? null} />
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Voltage</span>
                    <span className="text-sm font-medium text-foreground flex items-center gap-1">
                      <Gauge className="w-3.5 h-3.5 text-muted-foreground" />
                      {live?.voltageV != null ? `${live.voltageV.toFixed(1)} V` : "—"}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Temp</span>
                    <span className="text-sm font-medium text-foreground flex items-center gap-1">
                      <Thermometer className="w-3.5 h-3.5 text-muted-foreground" />
                      {live?.temperatureC != null ? `${live.temperatureC.toFixed(1)}°C` : "—"}
                    </span>
                  </div>
                </div>
                {system.capacityKwh && (
                  <p className="text-[10px] text-muted-foreground">
                    Capacity: {system.capacityKwh} kWh
                    {live?.socPercent != null
                      ? ` · ${((live.socPercent / 100) * system.capacityKwh).toFixed(1)} kWh stored`
                      : ""}
                  </p>
                )}
              </div>
            </div>
          </CardContent>

          {/* Footer */}
          <div className="border-t border-border/50 bg-secondary/20 px-5 py-2.5 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {live?.lastMessageAt
                ? `Last data: ${new Date(live.lastMessageAt).toLocaleTimeString()}`
                : "No data received"}
            </span>
            <button
              onClick={() => setDeleteOpen(true)}
              className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
              title="Remove BESS system"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </Card>
      </motion.div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="bg-card border-border/50">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {system.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will disconnect from the MQTT broker and remove all stored telemetry for this BESS system.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border/50">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Removing…</> : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
