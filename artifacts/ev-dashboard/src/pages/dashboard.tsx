import { useState, useEffect, useCallback } from "react";
import { Link, useLocation } from "wouter";
import { useListChargers, useListSessions } from "@workspace/api-client-react";
import { SummaryStats } from "@/components/summary-stats";
import { ChargerCard } from "@/components/charger-card";
import { SessionsTable } from "@/components/sessions-table";
import { AddChargerDialog } from "@/components/add-charger-dialog";
import { ConnectGuideDialog } from "@/components/connect-guide-dialog";
import { BessCard, type BessSystemWithLive } from "@/components/bess-card";
import { AddBessDialog } from "@/components/add-bess-dialog";
import { SimulateDialog } from "@/components/simulate-dialog";
import { RefreshCw, Plus, Wifi, Copy, CheckCircle2, BookOpen, Battery, ScrollText, LogOut, FlaskConical } from "lucide-react";
import vceLogo from "@assets/Gemini_Generated_Image_z1v82cz1v82cz1v8_1773834501500.png";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth";

export function Dashboard() {
  const { logout } = useAuth();
  const [, navigate] = useLocation();
  const [addOpen, setAddOpen] = useState(false);
  const [addBessOpen, setAddBessOpen] = useState(false);
  const [guidesOpen, setGuidesOpen] = useState(false);
  const [simulateOpen, setSimulateOpen] = useState(false);
  const [ocppBaseUrl, setOcppBaseUrl] = useState("");
  const [urlCopied, setUrlCopied] = useState(false);
  const [bessSystems, setBessSystems] = useState<BessSystemWithLive[]>([]);

  useEffect(() => {
    fetch("/api/v1/config", { credentials: "include" })
      .then(r => r.json())
      .then(cfg => setOcppBaseUrl(cfg.ocppUrl ?? ""))
      .catch(() => {});
  }, []);

  const fetchBess = useCallback(() => {
    fetch("/api/v1/bess", { credentials: "include" })
      .then(r => r.json())
      .then(data => Array.isArray(data) && setBessSystems(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchBess();
    const interval = setInterval(fetchBess, 8000);
    return () => clearInterval(interval);
  }, [fetchBess]);

  const {
    data: chargers = [],
    isLoading: isLoadingChargers,
    isRefetching: isRefetchingChargers,
    refetch: refetchChargers,
  } = useListChargers({
    query: { refetchInterval: 10000 },
  });

  const {
    data: sessions = [],
    isLoading: isLoadingSessions,
    isRefetching: isRefetchingSessions,
    refetch: refetchSessions,
  } = useListSessions({
    query: { refetchInterval: 10000 },
  });

  const isUpdating = isRefetchingChargers || isRefetchingSessions;
  const isLoading = isLoadingChargers || isLoadingSessions;

  function handleRefresh() {
    refetchChargers();
    refetchSessions();
  }

  function copyOcppUrl() {
    navigator.clipboard.writeText(ocppBaseUrl).then(() => {
      setUrlCopied(true);
      setTimeout(() => setUrlCopied(false), 2000);
    });
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center relative">
        <img
          src={`${import.meta.env.BASE_URL}images/dashboard-bg.png`}
          alt="bg"
          className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none -z-10"
        />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <div className="w-16 h-16 rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
          <h2 className="font-display font-bold text-xl text-foreground tracking-tight">
            Initializing Command Center...
          </h2>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-20 relative overflow-hidden">
      <img
        src={`${import.meta.env.BASE_URL}images/dashboard-bg.png`}
        alt="Dashboard Background"
        className="fixed inset-0 w-full h-full object-cover opacity-40 pointer-events-none -z-10"
      />
      <div className="fixed inset-0 bg-background/80 backdrop-blur-[2px] pointer-events-none -z-10" />

      {/* Header */}
      <header className="border-b border-border/50 bg-background/50 backdrop-blur-xl sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-white rounded-xl p-1 shadow-md shadow-primary/20">
              <img src={vceLogo} alt="VCE Logo" className="h-8 w-auto" />
            </div>
            <h1 className="font-display font-bold text-xl tracking-tight text-foreground">
              VCE <span className="text-primary">EV Backend</span>
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground bg-secondary/50 px-3 py-1.5 rounded-full border border-border/50">
              <RefreshCw className={`w-3.5 h-3.5 ${isUpdating ? "animate-spin text-primary" : ""}`} />
              {isUpdating ? "Syncing..." : "Live"}
            </div>
            <Link href="/logs">
              <Button size="sm" variant="outline" className="rounded-full gap-1.5 border-border/50">
                <ScrollText className="w-3.5 h-3.5" />
                Logs
              </Button>
            </Link>
            <Button size="sm" variant="outline" onClick={() => setGuidesOpen(true)} className="rounded-full gap-1.5 border-border/50">
              <BookOpen className="w-3.5 h-3.5" />
              Guides
            </Button>
            <Button size="sm" variant="outline" onClick={() => setSimulateOpen(true)} className="rounded-full gap-1.5 border-border/50 text-violet-400 hover:text-violet-300 hover:border-violet-500/40">
              <FlaskConical className="w-3.5 h-3.5" />
              Simulate
            </Button>
            <Button size="sm" onClick={() => setAddOpen(true)} className="rounded-full gap-1.5">
              <Plus className="w-3.5 h-3.5" />
              Add Charger
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void logout()} className="rounded-full gap-1.5 text-muted-foreground hover:text-foreground">
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8 space-y-10 relative z-10">

        {/* OCPP Connection Banner */}
        {ocppBaseUrl && (
          <section>
            <div className="rounded-xl border border-primary/20 bg-primary/5 backdrop-blur-sm px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                  <Wifi className="w-5 h-5 text-primary" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-primary uppercase tracking-wider mb-0.5">
                    OCPP 1.6J Server · WebSocket
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="text-sm font-mono text-foreground truncate">{ocppBaseUrl}</code>
                    <button
                      onClick={copyOcppUrl}
                      className={cn(
                        "shrink-0 p-1 rounded transition-colors",
                        urlCopied
                          ? "text-success"
                          : "text-muted-foreground hover:text-foreground hover:bg-secondary"
                      )}
                      title="Copy server URL"
                    >
                      {urlCopied ? (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
              <p className="text-xs text-muted-foreground sm:text-right shrink-0">
                Append <code className="text-foreground/80 font-mono bg-secondary/50 px-1 rounded">/{"{charger-id}"}</code> to connect a device.
                <br className="hidden sm:block" />
                <span className="hidden sm:inline">Hover a card → </span>
                <Wifi className="inline w-3 h-3 mx-0.5 text-primary" /> for brand-specific setup guide.
              </p>
            </div>
          </section>
        )}

        {/* Stats */}
        <section>
          <SummaryStats chargers={chargers} sessions={sessions} />
        </section>

        {/* Chargers Grid */}
        <section>
          <div className="flex items-center justify-between mb-6">
            <h2 className="font-display font-bold text-2xl text-foreground flex items-center gap-2">
              Charge Points
              {chargers.length > 0 && (
                <span className="text-base font-normal text-muted-foreground">
                  ({chargers.length})
                </span>
              )}
            </h2>
          </div>

          {chargers.length === 0 ? (
            <div
              onClick={() => setAddOpen(true)}
              className="p-12 text-center border border-dashed border-border/50 rounded-2xl bg-card/20 cursor-pointer hover:border-primary/40 hover:bg-primary/5 transition-all duration-200 group"
            >
              <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform duration-200">
                <Plus className="w-6 h-6 text-primary" />
              </div>
              <p className="text-foreground font-medium mb-1">No charge points yet</p>
              <p className="text-muted-foreground text-sm">Click to register your first charger</p>
            </div>
          ) : (
            <motion.div
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
              initial="hidden"
              animate="visible"
              variants={{
                hidden: { opacity: 0 },
                visible: {
                  opacity: 1,
                  transition: { staggerChildren: 0.1 },
                },
              }}
            >
              {chargers.map((charger) => (
                <ChargerCard
                  key={charger.id}
                  charger={charger}
                  ocppBaseUrl={ocppBaseUrl}
                  onClick={() => navigate(`/chargers/${encodeURIComponent(charger.id)}`)}
                  onDelete={handleRefresh}
                />
              ))}
            </motion.div>
          )}
        </section>

        {/* BESS Section */}
        <section>
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="font-display font-bold text-2xl text-foreground flex items-center gap-2">
                <Battery className="w-6 h-6 text-primary" />
                Battery Storage
                {bessSystems.length > 0 && (
                  <span className="text-base font-normal text-muted-foreground">({bessSystems.length})</span>
                )}
              </h2>
              <p className="text-sm text-muted-foreground mt-1">BESS systems connected via MQTT</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setAddBessOpen(true)} className="rounded-full gap-1.5 border-border/50">
              <Plus className="w-3.5 h-3.5" />
              Add BESS
            </Button>
          </div>

          {bessSystems.length === 0 ? (
            <div
              onClick={() => setAddBessOpen(true)}
              className="p-12 text-center border border-dashed border-border/50 rounded-2xl bg-card/20 cursor-pointer hover:border-primary/40 hover:bg-primary/5 transition-all duration-200 group"
            >
              <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-4 group-hover:scale-110 transition-transform duration-200">
                <Battery className="w-6 h-6 text-primary" />
              </div>
              <p className="text-foreground font-medium mb-1">No BESS systems configured</p>
              <p className="text-muted-foreground text-sm">Click to connect a battery storage system via MQTT</p>
            </div>
          ) : (
            <motion.div
              className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
              initial="hidden"
              animate="visible"
              variants={{ hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.1 } } }}
            >
              {bessSystems.map(system => (
                <BessCard key={system.id} system={system} onDelete={fetchBess} />
              ))}
            </motion.div>
          )}
        </section>

        {/* Sessions Table */}
        <section>
          <div className="flex items-center justify-between mb-6">
            <h2 className="font-display font-bold text-2xl text-foreground">
              Recent Sessions
            </h2>
          </div>
          <SessionsTable sessions={sessions} />
        </section>
      </main>

      <AddChargerDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onSuccess={handleRefresh}
      />

      <ConnectGuideDialog
        open={guidesOpen}
        onOpenChange={setGuidesOpen}
        chargers={chargers}
        ocppBaseUrl={ocppBaseUrl}
      />

      <AddBessDialog
        open={addBessOpen}
        onOpenChange={setAddBessOpen}
        onSuccess={fetchBess}
      />

      <SimulateDialog
        open={simulateOpen}
        onOpenChange={setSimulateOpen}
        onSuccess={handleRefresh}
      />
    </div>
  );
}
