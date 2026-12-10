import { Zap, Activity, AlertTriangle, CheckCircle2 } from "lucide-react";
import { Card, CardContent } from "./ui/card";
import { motion } from "framer-motion";
import type { ChargePoint, Session } from "@workspace/api-client-react/src/generated/api.schemas";

interface SummaryStatsProps {
  chargers: ChargePoint[];
  sessions: Session[];
}

export function SummaryStats({ chargers, sessions }: SummaryStatsProps) {
  const total = chargers.length;
  const online = chargers.filter(c => c.status === 'Available' || c.status === 'Charging').length;
  const faulted = chargers.filter(c => c.status === 'Faulted').length;
  const activeSessions = sessions.filter(s => s.status === 'Active').length;

  const stats = [
    {
      title: "Total Chargers",
      value: total,
      icon: Zap,
      color: "text-primary",
      bg: "bg-primary/10",
      border: "border-primary/20",
    },
    {
      title: "Online & Ready",
      value: online,
      icon: CheckCircle2,
      color: "text-success",
      bg: "bg-success/10",
      border: "border-success/20",
    },
    {
      title: "Active Sessions",
      value: activeSessions,
      icon: Activity,
      color: "text-info",
      bg: "bg-info/10",
      border: "border-info/20",
    },
    {
      title: "Needs Attention",
      value: faulted,
      icon: AlertTriangle,
      color: faulted > 0 ? "text-destructive" : "text-muted-foreground",
      bg: faulted > 0 ? "bg-destructive/10" : "bg-muted",
      border: faulted > 0 ? "border-destructive/20" : "border-border",
    }
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
      {stats.map((stat, i) => (
        <motion.div
          key={stat.title}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: i * 0.1 }}
        >
          <Card className="border border-border/50 bg-card/40 hover:bg-card/60 transition-colors">
            <CardContent className="p-6 flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-muted-foreground mb-1">{stat.title}</p>
                <h3 className="text-3xl font-display font-bold text-foreground">{stat.value}</h3>
              </div>
              <div className={`p-3 rounded-xl border ${stat.bg} ${stat.border}`}>
                <stat.icon className={`w-6 h-6 ${stat.color}`} />
              </div>
            </CardContent>
          </Card>
        </motion.div>
      ))}
    </div>
  );
}
