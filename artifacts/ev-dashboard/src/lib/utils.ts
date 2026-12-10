import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatEnergy(start?: number | null, stop?: number | null) {
  if (start != null && stop != null && stop >= start) {
    return ((stop - start) / 1000).toFixed(2) + " kWh";
  }
  return "-";
}

export function getStatusTheme(status: string | undefined | null) {
  const s = (status || "").toLowerCase();
  switch (s) {
    case 'available':
      return {
        badge: 'bg-success/10 text-success border-success/20',
        dot: 'bg-success',
        border: 'group-hover:border-success/50',
        glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(34,197,94,0.15)]'
      };
    case 'charging':
      return {
        badge: 'bg-info/10 text-info border-info/20',
        dot: 'bg-info',
        border: 'group-hover:border-info/50',
        glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(59,130,246,0.15)]'
      };
    case 'faulted':
      return {
        badge: 'bg-destructive/10 text-destructive border-destructive/20',
        dot: 'bg-destructive',
        border: 'group-hover:border-destructive/50',
        glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(239,68,68,0.15)]'
      };
    case 'unavailable':
      return {
        badge: 'bg-warning/10 text-warning border-warning/20',
        dot: 'bg-warning',
        border: 'group-hover:border-warning/50',
        glow: 'group-hover:shadow-[0_0_30px_-5px_rgba(234,179,8,0.15)]'
      };
    case 'offline':
    default:
      return {
        badge: 'bg-muted text-muted-foreground border-border',
        dot: 'bg-muted-foreground',
        border: 'group-hover:border-border',
        glow: ''
      };
  }
}
