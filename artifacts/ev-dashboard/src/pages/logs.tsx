import { useState, useEffect, useCallback, useRef } from "react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity, AlertTriangle, Info, Zap, ArrowLeft,
  RefreshCw, ChevronDown, Filter, Trash2, Clock, LogOut,
} from "lucide-react";
import vceLogo from "@assets/Gemini_Generated_Image_z1v82cz1v82cz1v8_1773834501500.png";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth";

interface OcppLog {
  id: number;
  occurredAt: string;
  chargePointId: string | null;
  category: "event" | "error" | "session";
  level: "info" | "warn" | "error";
  action: string;
  message: string;
  detail: string | null;
}

interface LogsResponse {
  logs: OcppLog[];
  total: number;
  limit: number;
  offset: number;
}

const CATEGORIES = [
  { value: "all",     label: "All",      color: "text-foreground" },
  { value: "error",   label: "Errors",   color: "text-red-400" },
  { value: "event",   label: "Events",   color: "text-blue-400" },
  { value: "session", label: "Sessions", color: "text-green-400" },
];

const LEVEL_BADGE: Record<string, string> = {
  info:  "bg-blue-500/10  text-blue-400  border-blue-500/20",
  warn:  "bg-amber-500/10 text-amber-400 border-amber-500/20",
  error: "bg-red-500/10   text-red-400   border-red-500/20",
};

const CATEGORY_DOT: Record<string, string> = {
  event:   "bg-blue-400",
  error:   "bg-red-400",
  session: "bg-green-400",
};

const ACTION_ICON: Record<string, React.ReactNode> = {
  Connected:        <Zap className="w-3.5 h-3.5 text-green-400" />,
  Disconnected:     <Zap className="w-3.5 h-3.5 text-amber-400" />,
  BootNotification: <Activity className="w-3.5 h-3.5 text-blue-400" />,
  StartTransaction: <Zap className="w-3.5 h-3.5 text-green-400" />,
  StopTransaction:  <Zap className="w-3.5 h-3.5 text-orange-400" />,
};

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const s = Math.floor(diff / 1000);
  if (s < 60)  return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60)  return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24)  return `${h}h ago`;
  return new Date(iso).toLocaleDateString();
}

function absTime(iso: string): string {
  return new Date(iso).toLocaleString();
}

function LogRow({ log, idx }: { log: OcppLog; idx: number }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <motion.div
      key={log.id}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: idx * 0.02, duration: 0.15 }}
    >
      <button
        onClick={() => setExpanded(v => !v)}
        className={cn(
          "w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-white/5 transition-colors border-b border-border/30",
          log.level === "error" && "bg-red-500/5 hover:bg-red-500/10",
        )}
      >
        <span className={cn(
          "mt-0.5 shrink-0 w-1.5 h-1.5 rounded-full",
          CATEGORY_DOT[log.category] ?? "bg-muted-foreground",
        )} />

        <span className="shrink-0 mt-0.5">
          {ACTION_ICON[log.action] ?? (
            log.level === "error"
              ? <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
              : <Info className="w-3.5 h-3.5 text-muted-foreground" />
          )}
        </span>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={cn(
              "text-xs font-mono px-1.5 py-0.5 rounded border font-medium",
              LEVEL_BADGE[log.level] ?? LEVEL_BADGE.info,
            )}>
              {log.level.toUpperCase()}
            </span>
            <span className="text-xs font-semibold text-foreground/80 font-mono">
              {log.action}
            </span>
            {log.chargePointId && (
              <span className="text-xs text-muted-foreground font-mono bg-secondary/60 px-1.5 py-0.5 rounded">
                {log.chargePointId}
              </span>
            )}
          </div>
          <p className="text-sm text-foreground/90 mt-1 leading-snug">{log.message}</p>
        </div>

        <div className="shrink-0 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="w-3 h-3" />
          <span title={absTime(log.occurredAt)}>{relativeTime(log.occurredAt)}</span>
          <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", expanded && "rotate-180")} />
        </div>
      </button>

      <AnimatePresence>
        {expanded && log.detail && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="overflow-hidden"
          >
            <div className="px-4 py-3 bg-card/60 border-b border-border/30 ml-7">
              <p className="text-xs font-mono text-muted-foreground whitespace-pre-wrap break-all">{log.detail}</p>
              <p className="text-xs text-muted-foreground/60 mt-1">{absTime(log.occurredAt)}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

const PAGE_SIZE = 100;

export function Logs() {
  const { logout } = useAuth();
  const [category, setCategory]       = useState("all");
  const [chargerFilter, setCharger]   = useState("all");
  const [chargers, setChargers]       = useState<string[]>([]);
  const [logs, setLogs]               = useState<OcppLog[]>([]);
  const [total, setTotal]             = useState(0);
  const [offset, setOffset]           = useState(0);
  const [loading, setLoading]         = useState(true);
  const [syncing, setSyncing]         = useState(false);
  const intervalRef                   = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchLogs = useCallback(async (opts?: { reset?: boolean }) => {
    const currentOffset = opts?.reset ? 0 : offset;
    if (opts?.reset) setOffset(0);

    setSyncing(true);
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(currentOffset),
      });
      if (category !== "all")     params.set("category",       category);
      if (chargerFilter !== "all") params.set("chargePointId", chargerFilter);

      const res = await fetch(`/api/v1/logs?${params}`, { credentials: "include" });
      if (!res.ok) return;
      const data: LogsResponse = await res.json();
      setLogs(data.logs);
      setTotal(data.total);
    } catch {}
    finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [category, chargerFilter, offset]);

  const fetchChargers = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/chargers", { credentials: "include" });
      if (!res.ok) return;
      const data = await res.json();
      setChargers((data as { id: string }[]).map(c => c.id));
    } catch {}
  }, []);

  useEffect(() => { fetchChargers(); }, [fetchChargers]);

  useEffect(() => {
    fetchLogs({ reset: true });
  }, [category, chargerFilter]);

  useEffect(() => {
    intervalRef.current = setInterval(() => fetchLogs(), 5000);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [fetchLogs]);

  const errorCount = logs.filter(l => l.level === "error").length;

  return (
    <div className="min-h-screen pb-20 relative overflow-hidden">
      <img
        src={`${import.meta.env.BASE_URL}images/dashboard-bg.png`}
        alt="bg"
        className="fixed inset-0 w-full h-full object-cover opacity-40 pointer-events-none -z-10"
      />
      <div className="fixed inset-0 bg-background/80 backdrop-blur-[2px] pointer-events-none -z-10" />

      {/* Header */}
      <header className="border-b border-border/50 bg-background/50 backdrop-blur-xl sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/">
              <button className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors text-sm">
                <ArrowLeft className="w-4 h-4" />
                Dashboard
              </button>
            </Link>
            <span className="text-border/60">|</span>
            <div className="flex items-center gap-2">
              <div className="bg-white rounded-lg p-0.5 shadow-md shadow-primary/20">
                <img src={vceLogo} alt="VCE Logo" className="h-6 w-auto" />
              </div>
              <h1 className="font-display font-bold text-lg tracking-tight text-foreground">
                Logs
              </h1>
              {total > 0 && (
                <span className="text-sm text-muted-foreground">({total})</span>
              )}
              {errorCount > 0 && (
                <span className="ml-1 px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 text-xs font-semibold border border-red-500/20">
                  {errorCount} error{errorCount !== 1 ? "s" : ""}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className={cn(
              "flex items-center gap-1.5 text-xs font-medium text-muted-foreground bg-secondary/50 px-2.5 py-1.5 rounded-full border border-border/50",
              syncing && "text-primary border-primary/30"
            )}>
              <RefreshCw className={cn("w-3 h-3", syncing && "animate-spin text-primary")} />
              {syncing ? "Syncing…" : "Live · 5s"}
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => fetchLogs()}
              className="rounded-full h-8 w-8 p-0"
              title="Refresh now"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void logout()} className="rounded-full gap-1.5 text-muted-foreground hover:text-foreground">
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 relative z-10 space-y-4">

        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Category tabs */}
          <div className="flex items-center bg-card/60 border border-border/50 rounded-xl p-1 gap-0.5 backdrop-blur-sm">
            {CATEGORIES.map(cat => (
              <button
                key={cat.value}
                onClick={() => setCategory(cat.value)}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-sm font-medium transition-all",
                  category === cat.value
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-white/5"
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Charger filter */}
          {chargers.length > 0 && (
            <div className="flex items-center gap-1.5 bg-card/60 border border-border/50 rounded-xl px-3 py-1.5 backdrop-blur-sm">
              <Filter className="w-3.5 h-3.5 text-muted-foreground" />
              <select
                value={chargerFilter}
                onChange={e => setCharger(e.target.value)}
                className="bg-transparent text-sm text-foreground focus:outline-none cursor-pointer"
              >
                <option value="all">All Chargers</option>
                {chargers.map(id => (
                  <option key={id} value={id}>{id}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex-1" />

          <span className="text-xs text-muted-foreground">
            Showing {logs.length} of {total}
          </span>
        </div>

        {/* Log list */}
        <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur-sm overflow-hidden">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <div className="w-8 h-8 rounded-full border-2 border-primary/20 border-t-primary animate-spin" />
            </div>
          ) : logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-4">
                <Activity className="w-6 h-6 text-primary/60" />
              </div>
              <p className="text-foreground font-medium mb-1">No logs yet</p>
              <p className="text-muted-foreground text-sm">
                {category === "error"
                  ? "No errors recorded — your chargers are running clean"
                  : "Connect a charger to start seeing OCPP events here"}
              </p>
            </div>
          ) : (
            <div>
              {logs.map((log, idx) => (
                <LogRow key={log.id} log={log} idx={idx} />
              ))}

              {/* Pagination */}
              {total > PAGE_SIZE && (
                <div className="flex items-center justify-center gap-3 p-4 border-t border-border/30">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={offset === 0}
                    onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                    className="rounded-full"
                  >
                    Previous
                  </Button>
                  <span className="text-sm text-muted-foreground">
                    {Math.floor(offset / PAGE_SIZE) + 1} / {Math.ceil(total / PAGE_SIZE)}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={offset + PAGE_SIZE >= total}
                    onClick={() => setOffset(offset + PAGE_SIZE)}
                    className="rounded-full"
                  >
                    Next
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground px-1">
          <span className="font-medium text-foreground/70">Categories:</span>
          {[
            { dot: "bg-blue-400",  label: "Events — OCPP protocol messages" },
            { dot: "bg-red-400",   label: "Errors — fault codes & failures" },
            { dot: "bg-green-400", label: "Sessions — charge transactions" },
          ].map(({ dot, label }) => (
            <span key={label} className="flex items-center gap-1.5">
              <span className={cn("w-2 h-2 rounded-full", dot)} />
              {label}
            </span>
          ))}
          <span className="ml-auto">Click a row to expand detail</span>
        </div>

      </main>
    </div>
  );
}
