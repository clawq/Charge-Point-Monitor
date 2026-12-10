import { format } from "date-fns";
import { useLocation } from "wouter";
import { Badge } from "./ui/badge";
import { formatEnergy } from "@/lib/utils";
import type { Session } from "@workspace/api-client-react/src/generated/api.schemas";
import { BatteryCharging, History, ExternalLink } from "lucide-react";

export function SessionsTable({ sessions }: { sessions: Session[] }) {
  const [, navigate] = useLocation();

  if (!sessions || sessions.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center border rounded-2xl border-dashed border-border/50 bg-card/20">
        <History className="w-12 h-12 text-muted-foreground/30 mb-4" />
        <h3 className="text-lg font-display font-semibold text-foreground">No sessions yet</h3>
        <p className="text-sm text-muted-foreground max-w-sm mt-1">Charging sessions will appear here once transactions are started.</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-border/50 bg-card/40 backdrop-blur-sm shadow-xl shadow-black/10">
      <table className="w-full text-sm text-left">
        <thead className="text-xs uppercase bg-secondary/50 text-muted-foreground border-b border-border/50">
          <tr>
            <th className="px-6 py-4 font-semibold">Status</th>
            <th className="px-6 py-4 font-semibold">Charge Point</th>
            <th className="px-6 py-4 font-semibold">Start Time</th>
            <th className="px-6 py-4 font-semibold">End Time</th>
            <th className="px-6 py-4 font-semibold text-right">Energy Delivered</th>
            <th className="px-2 py-4 w-8" />
          </tr>
        </thead>
        <tbody className="divide-y divide-border/30">
          {sessions.map((session) => (
            <tr
              key={session.id}
              onClick={() => navigate(`/sessions/${session.id}`)}
              className="hover:bg-secondary/20 transition-colors group cursor-pointer"
            >
              <td className="px-6 py-4">
                {session.status === 'Active' ? (
                  <Badge variant="info" className="animate-pulse">
                    <BatteryCharging className="w-3 h-3 mr-1" /> Active
                  </Badge>
                ) : (
                  <Badge variant="secondary">Completed</Badge>
                )}
              </td>
              <td className="px-6 py-4 font-medium text-foreground">
                {session.chargePointId || '-'}
              </td>
              <td className="px-6 py-4 text-muted-foreground">
                {session.startTime ? format(new Date(session.startTime), "MMM d, HH:mm:ss") : '-'}
              </td>
              <td className="px-6 py-4 text-muted-foreground">
                {session.endTime ? format(new Date(session.endTime), "MMM d, HH:mm:ss") : '-'}
              </td>
              <td className="px-6 py-4 text-right font-mono font-medium text-primary group-hover:text-primary-foreground transition-colors">
                {formatEnergy(session.meterStart, session.meterStop)}
              </td>
              <td className="px-2 py-4 text-muted-foreground/40 group-hover:text-muted-foreground transition-colors">
                <ExternalLink className="w-3.5 h-3.5" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
