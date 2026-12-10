import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { useGetChargerTelemetry } from "@workspace/api-client-react";
import { Activity, Clock, Zap } from "lucide-react";
import { format } from "date-fns";

export function TelemetryDialog({ 
  chargerId, 
  open, 
  onOpenChange 
}: { 
  chargerId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: telemetry, isLoading } = useGetChargerTelemetry(
    chargerId || "", 
    { limit: 10 },
    { query: { enabled: !!chargerId && open, refetchInterval: 5000 } }
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Activity className="text-primary w-5 h-5" />
            Live Telemetry: {chargerId}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
          {isLoading ? (
            <div className="flex flex-col gap-3 py-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-16 rounded-xl bg-muted/50 animate-pulse" />
              ))}
            </div>
          ) : telemetry && telemetry.length > 0 ? (
            <div className="grid gap-3">
              {telemetry.map((t) => (
                <div key={t.id} className="flex items-center justify-between p-4 rounded-xl border border-border/50 bg-secondary/30 hover:bg-secondary/50 transition-colors">
                  <div className="flex flex-col gap-1">
                    <span className="font-semibold text-foreground flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-primary" />
                      {t.measurand}
                    </span>
                    <span className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {format(new Date(t.time), "HH:mm:ss")}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-lg font-mono font-bold text-foreground">
                      {t.value.toFixed(2)}
                    </span>
                    <span className="text-sm text-muted-foreground ml-1">
                      {t.unit || ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-10">
              <Activity className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
              <p className="text-muted-foreground">No telemetry data available.</p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
