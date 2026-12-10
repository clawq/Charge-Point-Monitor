import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";
import { Loader2, Battery, ChevronDown, ChevronUp, Info } from "lucide-react";

interface AddBessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

interface FormState {
  name: string;
  host: string;
  port: string;
  unitId: string;
  pollIntervalMs: string;
  regSoc: string;
  regPower: string;
  regVoltage: string;
  regCurrent: string;
  regTemp: string;
  scaleFactor: string;
  capacityKwh: string;
}

const DEFAULTS: FormState = {
  name: "", host: "", port: "502", unitId: "1", pollIntervalMs: "5000",
  regSoc: "", regPower: "", regVoltage: "", regCurrent: "", regTemp: "",
  scaleFactor: "10", capacityKwh: "",
};

function Field({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium text-foreground">{label}</label>
      {children}
      {note && <p className="text-xs text-muted-foreground leading-relaxed">{note}</p>}
    </div>
  );
}

function Input({ value, onChange, placeholder, type = "text", className }: {
  value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className={cn(
        "w-full rounded-md border border-border/50 bg-secondary/50 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary",
        className
      )}
    />
  );
}

export function AddBessDialog({ open, onOpenChange, onSuccess }: AddBessDialogProps) {
  const [form, setForm] = useState<FormState>(DEFAULTS);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set(key: keyof FormState) {
    return (v: string) => setForm(f => ({ ...f, [key]: v }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.host.trim()) {
      setError("Name and Host/IP are required.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/bess", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          host: form.host.trim(),
          port: form.port || 502,
          unitId: form.unitId || 1,
          pollIntervalMs: form.pollIntervalMs || 5000,
          regSoc: form.regSoc || undefined,
          regPower: form.regPower || undefined,
          regVoltage: form.regVoltage || undefined,
          regCurrent: form.regCurrent || undefined,
          regTemp: form.regTemp || undefined,
          scaleFactor: form.scaleFactor || 10,
          capacityKwh: form.capacityKwh || undefined,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }

      setForm(DEFAULTS);
      setShowAdvanced(false);
      onSuccess();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add BESS system");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onClose={() => onOpenChange(false)} className="max-w-lg max-h-[90vh] overflow-y-auto bg-card border-border/50">
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-xl flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
              <Battery className="w-4 h-4 text-primary" />
            </div>
            Add BESS System
          </DialogTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Connect a Battery Energy Storage System via Modbus TCP.
          </p>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5 mt-2">
          {/* Identity */}
          <Field label="Name *">
            <Input value={form.name} onChange={set("name")} placeholder="Home BESS, Site Battery…" />
          </Field>

          {/* Connection */}
          <div className="rounded-lg border border-border/50 bg-secondary/20 p-4 space-y-4">
            <p className="text-sm font-semibold text-foreground">Modbus TCP Connection</p>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <Field label="Host / IP Address *">
                  <Input value={form.host} onChange={set("host")} placeholder="192.168.1.100" />
                </Field>
              </div>
              <Field label="Port">
                <Input value={form.port} onChange={set("port")} placeholder="502" type="number" />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Unit ID" note="Modbus slave/unit identifier">
                <Input value={form.unitId} onChange={set("unitId")} placeholder="1" type="number" />
              </Field>
              <Field label="Poll Interval (ms)" note="How often to read registers">
                <Input value={form.pollIntervalMs} onChange={set("pollIntervalMs")} placeholder="5000" type="number" />
              </Field>
            </div>
          </div>

          {/* Holding Registers */}
          <div className="rounded-lg border border-border/50 bg-secondary/20 p-4 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-semibold text-foreground">Holding Registers</p>
              <div className="flex items-center gap-1 text-xs text-muted-foreground bg-secondary/50 rounded px-1.5 py-0.5 shrink-0">
                <Info className="w-3 h-3" />
                Decimal addresses
              </div>
            </div>
            <p className="text-xs text-muted-foreground -mt-1">
              Enter the register address for each measurand as specified in your BESS manual.
              Signed values (power, current, temp) are automatically converted from unsigned 16-bit.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="SOC register" note="0–100 % (scaled)">
                <Input value={form.regSoc} onChange={set("regSoc")} placeholder="e.g. 100" type="number" />
              </Field>
              <Field label="Power register" note="kW, signed (scaled)">
                <Input value={form.regPower} onChange={set("regPower")} placeholder="e.g. 101" type="number" />
              </Field>
              <Field label="Voltage register" note="V (scaled)">
                <Input value={form.regVoltage} onChange={set("regVoltage")} placeholder="e.g. 102" type="number" />
              </Field>
              <Field label="Current register" note="A, signed (scaled)">
                <Input value={form.regCurrent} onChange={set("regCurrent")} placeholder="e.g. 103" type="number" />
              </Field>
              <Field label="Temperature register" note="°C, signed (scaled)">
                <Input value={form.regTemp} onChange={set("regTemp")} placeholder="e.g. 104" type="number" />
              </Field>
              <Field label="Scale factor (divisor)" note="raw ÷ factor = value">
                <Input value={form.scaleFactor} onChange={set("scaleFactor")} placeholder="10" type="number" />
              </Field>
            </div>
          </div>

          {/* Optional */}
          <button
            type="button"
            onClick={() => setShowAdvanced(v => !v)}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            Optional settings
          </button>

          {showAdvanced && (
            <div className="rounded-lg border border-border/40 p-4">
              <Field label="Battery Capacity (kWh)">
                <Input value={form.capacityKwh} onChange={set("capacityKwh")} placeholder="100" type="number" />
              </Field>
            </div>
          )}

          {error && (
            <div className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} className="border-border/50">
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="gap-1.5">
              {saving
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Connecting…</>
                : <><Battery className="w-3.5 h-3.5" />Add BESS</>}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
