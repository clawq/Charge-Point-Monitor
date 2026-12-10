import { useState } from "react";
import { AlertCircle, Clock, Info, CheckCircle2, ChevronRight, Trash2, Loader2, Wifi, Activity } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { Card, CardContent } from "./ui/card";
import { getStatusTheme, cn } from "@/lib/utils";
import type { ChargePoint } from "@workspace/api-client-react/src/generated/api.schemas";
import { motion } from "framer-motion";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { ConnectGuideDialog } from "./connect-guide-dialog";

interface ChargerCardProps {
  charger: ChargePoint;
  onClick: () => void;
  onDelete?: () => void;
  ocppBaseUrl?: string;
}

export function ChargerCard({ charger, onClick, onDelete, ocppBaseUrl = "" }: ChargerCardProps) {
  const theme = getStatusTheme(charger.status);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isOnline = charger.lastSeen
    ? (new Date().getTime() - new Date(charger.lastSeen).getTime()) < 5 * 60 * 1000
    : false;

  async function handleDelete() {
    setDeleting(true);
    try {
      await fetch(`/api/v1/chargers/${encodeURIComponent(charger.id)}`, { method: "DELETE", credentials: "include" });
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
        whileTap={{ scale: 0.99 }}
        variants={{
          hidden: { opacity: 0, y: 20 },
          visible: { opacity: 1, y: 0, transition: { duration: 0.4 } },
        }}
      >
        <Card
          className={cn(
            "relative cursor-pointer transition-all duration-300 border-border/50 overflow-hidden",
            theme.border,
            theme.glow
          )}
          onClick={onClick}
        >
          <div className={cn("absolute top-0 left-0 w-1 h-full", theme.dot)} />

          <CardContent className="p-5 pb-0">
            {/* Header row: charger ID + status badge */}
            <div className="flex justify-between items-start mb-4 pl-1">
              <div>
                <h3 className="font-display font-bold text-lg text-foreground">
                  {charger.id}
                </h3>
                <p className="text-sm text-muted-foreground flex items-center gap-1.5 mt-0.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  {charger.vendor || "Unknown"}{charger.model ? ` · ${charger.model}` : ""}
                </p>
              </div>
              <div className={cn("px-2.5 py-1 rounded-full text-xs font-semibold border backdrop-blur-md flex items-center gap-1.5 shrink-0", theme.badge)}>
                <span className={cn("w-1.5 h-1.5 rounded-full shadow-[0_0_5px_currentColor]", theme.dot)} />
                {charger.status}
              </div>
            </div>

            {/* Stats row */}
            <div className="grid grid-cols-2 gap-4 pl-1 mb-5">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Last Seen</span>
                <span className="text-sm font-medium text-foreground flex items-center gap-1.5">
                  <Clock className={cn("w-3.5 h-3.5 shrink-0", isOnline ? "text-success" : "text-muted-foreground")} />
                  {charger.lastSeen ? formatDistanceToNow(new Date(charger.lastSeen), { addSuffix: true }) : "Never"}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Error State</span>
                <span className="text-sm font-medium text-foreground flex items-center gap-1.5">
                  {charger.errorCode === "NoError" || !charger.errorCode ? (
                    <><CheckCircle2 className="w-3.5 h-3.5 text-success" />OK</>
                  ) : (
                    <><AlertCircle className="w-3.5 h-3.5 text-destructive" />{charger.errorCode}</>
                  )}
                </span>
              </div>
            </div>
          </CardContent>

          {/* Permanent footer — always visible */}
          <div
            className="border-t border-border/50 bg-secondary/20 px-5 py-2.5 flex items-center justify-between"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={onClick}
              className="flex items-center gap-1.5 text-xs text-primary font-medium hover:text-primary/80 transition-colors"
            >
              <Activity className="w-3.5 h-3.5" />
              Live Telemetry
            </button>
            <div className="flex items-center gap-1">
              <button
                onClick={e => { e.stopPropagation(); setConnectOpen(true); }}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors font-medium"
                title="Connection guide"
              >
                <Wifi className="w-3.5 h-3.5" />
                Guide
              </button>
              <button
                onClick={e => { e.stopPropagation(); setDeleteOpen(true); }}
                className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                title="Remove charger"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </Card>
      </motion.div>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="bg-card border-border/50">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {charger.id}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove the charger from the dashboard. Any existing sessions and telemetry data are preserved. The charger will need to be re-registered to reconnect.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border/50">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Removing...</> : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ConnectGuideDialog
        open={connectOpen}
        onOpenChange={setConnectOpen}
        chargerId={charger.id}
        chargerVendor={charger.vendor}
        chargerModel={charger.model}
        ocppBaseUrl={ocppBaseUrl}
      />
    </>
  );
}
