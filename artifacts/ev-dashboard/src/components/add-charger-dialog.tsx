import { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { cn } from "@/lib/utils";
import {
  Plus, Upload, CheckCircle2, AlertCircle, Copy, FileText,
  ChevronRight, Zap, MapPin, Loader2
} from "lucide-react";

interface Location {
  id: number;
  name: string;
  address?: string | null;
  city?: string | null;
  country?: string | null;
}

interface AddChargerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

const CSV_TEMPLATE = `id,location,address,city,country,vendor,model
CP-001,Downtown Hub,123 Main St,San Francisco,US,ABB,Terra 54
CP-002,Airport Fast Charge,Terminal 1,Los Angeles,US,Schneider,EVlink Pro`;

type ImportResult = { created: string[]; skipped: string[]; errors: string[] };

export function AddChargerDialog({ open, onOpenChange, onSuccess }: AddChargerDialogProps) {
  const [locations, setLocations] = useState<Location[]>([]);
  const [ocppUrl, setOcppUrl] = useState<string>("");
  const [tab, setTab] = useState<"manual" | "csv">("manual");
  const [step, setStep] = useState<"form" | "success">("form");
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [successIds, setSuccessIds] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Manual form state
  const [chargerId, setChargerId] = useState("");
  const [selectedLocationId, setSelectedLocationId] = useState<string>("");
  const [newLocationName, setNewLocationName] = useState("");
  const [newLocationCity, setNewLocationCity] = useState("");
  const [vendor, setVendor] = useState("");
  const [model, setModel] = useState("");
  const [useNewLocation, setUseNewLocation] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [manualError, setManualError] = useState("");

  // CSV state
  const [csvText, setCsvText] = useState("");
  const [csvParsed, setCsvParsed] = useState<Array<Record<string, string>>>([]);
  const [csvError, setCsvError] = useState("");
  const [csvSubmitting, setCsvSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch("/api/v1/locations", { credentials: "include" }).then(r => r.json()).then(setLocations).catch(() => {});
    fetch("/api/v1/config", { credentials: "include" }).then(r => r.json()).then(cfg => setOcppUrl(cfg.ocppUrl ?? "")).catch(() => {});
  }, [open]);

  function resetForm() {
    setChargerId(""); setSelectedLocationId(""); setNewLocationName(""); setNewLocationCity("");
    setVendor(""); setModel(""); setUseNewLocation(false); setManualError("");
    setCsvText(""); setCsvParsed([]); setCsvError("");
    setStep("form"); setImportResult(null); setSuccessIds([]); setTab("manual");
  }

  function handleClose() { resetForm(); onOpenChange(false); }

  // ── Manual submit ──────────────────────────────────────────────────────────

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    setManualError("");
    if (!chargerId.trim()) { setManualError("Charger ID is required"); return; }
    setSubmitting(true);
    try {
      let locationId: number | undefined;
      if (useNewLocation && newLocationName.trim()) {
        const locRes = await fetch("/api/v1/locations", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: newLocationName.trim(), city: newLocationCity.trim() }),
        });
        if (!locRes.ok) throw new Error("Failed to create location");
        locationId = (await locRes.json()).id;
      } else if (selectedLocationId && selectedLocationId !== "__none__") {
        locationId = parseInt(selectedLocationId, 10);
      }
      const res = await fetch("/api/v1/chargers", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: chargerId.trim(), locationId, vendor: vendor.trim() || undefined, model: model.trim() || undefined }),
      });
      if (!res.ok) { const b = await res.json(); throw new Error(b.error ?? "Failed"); }
      setSuccessIds([chargerId.trim()]);
      setStep("success");
      onSuccess();
    } catch (err: any) {
      setManualError(err.message ?? "An error occurred");
    } finally {
      setSubmitting(false);
    }
  }

  // ── CSV ────────────────────────────────────────────────────────────────────

  function parseCSV(text: string) {
    setCsvError("");
    const lines = text.trim().split("\n").filter(Boolean);
    if (lines.length < 2) { setCsvParsed([]); return; }
    const headers = lines[0].split(",").map(h => h.trim().toLowerCase().replace(/\s+/g, ""));
    if (!headers.includes("id")) { setCsvError('Missing required column: "id"'); setCsvParsed([]); return; }
    const rows = lines.slice(1)
      .map(line => Object.fromEntries(headers.map((h, i) => [h, (line.split(",")[i] ?? "").trim().replace(/^"|"$/g, "")])))
      .filter(r => r.id);
    setCsvParsed(rows);
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => { const text = ev.target?.result as string; setCsvText(text); parseCSV(text); };
    reader.readAsText(file);
  }

  async function handleCsvSubmit() {
    if (!csvParsed.length) return;
    setCsvSubmitting(true);
    try {
      const payload = csvParsed.map(row => ({
        id: row.id,
        locationName: row.location ?? row.locationname,
        locationAddress: row.address,
        locationCity: row.city,
        locationCountry: row.country,
        vendor: row.vendor,
        model: row.model,
      }));
      const res = await fetch("/api/v1/chargers/import", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      const result: ImportResult = await res.json();
      setImportResult(result); setSuccessIds(result.created); setStep("success");
      if (result.created.length > 0) onSuccess();
    } catch { setCsvError("Import failed. Please try again."); }
    finally { setCsvSubmitting(false); }
  }

  function copyUrl(id: string) {
    navigator.clipboard.writeText(`${ocppUrl}/${id}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent onClose={handleClose} className="max-w-2xl max-h-[90vh] overflow-y-auto bg-card border-border/50">
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-xl flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
              <Zap className="w-4 h-4 text-primary" />
            </div>
            {step === "success" ? "Chargers Registered" : "Add Charge Points"}
          </DialogTitle>
          <p className="text-sm text-muted-foreground mt-1">
            {step === "success"
              ? "Configure your charger(s) to connect to the OCPP server below."
              : "Register chargers manually or import a CSV file."}
          </p>
        </DialogHeader>

        {step === "success" ? (
          <SuccessStep ids={successIds} importResult={importResult} ocppUrl={ocppUrl} copied={copied} onCopy={copyUrl} onAddMore={resetForm} onClose={handleClose} />
        ) : (
          <Tabs value={tab} onValueChange={v => setTab(v as any)}>
            <TabsList className="w-full grid grid-cols-2 bg-secondary/50 rounded-xl h-10">
              <TabsTrigger value="manual" className="rounded-lg text-sm">
                <Plus className="w-3.5 h-3.5 mr-1.5" />Single Charger
              </TabsTrigger>
              <TabsTrigger value="csv" className="rounded-lg text-sm">
                <FileText className="w-3.5 h-3.5 mr-1.5" />CSV Import
              </TabsTrigger>
            </TabsList>

            {/* ── Manual Tab ── */}
            <TabsContent value="manual" className="mt-5">
              <form onSubmit={handleManualSubmit} className="space-y-5">
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium">Charger ID <span className="text-destructive">*</span></Label>
                  <Input value={chargerId} onChange={e => setChargerId(e.target.value)} placeholder="e.g. CP-001 or device serial number" className="bg-secondary/30 border-border/50" />
                  <p className="text-xs text-muted-foreground">Must match the Charge Point ID configured on the physical device.</p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium">Vendor</Label>
                    <Input value={vendor} onChange={e => setVendor(e.target.value)} placeholder="e.g. ABB, Schneider" className="bg-secondary/30 border-border/50" />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-sm font-medium">Model</Label>
                    <Input value={model} onChange={e => setModel(e.target.value)} placeholder="e.g. Terra 54" className="bg-secondary/30 border-border/50" />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-medium">Location</Label>
                    <button type="button" onClick={() => { setUseNewLocation(!useNewLocation); setSelectedLocationId(""); }} className="text-xs text-primary hover:underline">
                      {useNewLocation ? "Use existing" : "+ Create new"}
                    </button>
                  </div>
                  {useNewLocation ? (
                    <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border border-border/50 bg-secondary/20">
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">Name <span className="text-destructive">*</span></Label>
                        <Input value={newLocationName} onChange={e => setNewLocationName(e.target.value)} placeholder="Downtown Hub" className="bg-secondary/30 border-border/50 h-8 text-sm" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">City</Label>
                        <Input value={newLocationCity} onChange={e => setNewLocationCity(e.target.value)} placeholder="San Francisco" className="bg-secondary/30 border-border/50 h-8 text-sm" />
                      </div>
                    </div>
                  ) : (
                    <Select value={selectedLocationId} onValueChange={setSelectedLocationId}>
                      <SelectTrigger className="bg-secondary/30 border-border/50">
                        <SelectValue placeholder="Select location (optional)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">No location</SelectItem>
                        {locations.map(loc => (
                          <SelectItem key={loc.id} value={String(loc.id)}>
                            {loc.name}{loc.city ? ` · ${loc.city}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                {manualError && (
                  <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />{manualError}
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={handleClose} className="border-border/50">Cancel</Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Registering...</> : "Register Charger"}
                  </Button>
                </div>
              </form>
            </TabsContent>

            {/* ── CSV Tab ── */}
            <TabsContent value="csv" className="mt-5 space-y-4">
              <div className="p-3 rounded-lg bg-secondary/30 border border-border/50">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Expected Format</p>
                <code className="text-xs font-mono text-foreground/80 block whitespace-pre leading-relaxed">{CSV_TEMPLATE}</code>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" size="sm" className="border-border/50" onClick={() => fileInputRef.current?.click()}>
                  <Upload className="w-3.5 h-3.5 mr-1.5" />Upload File
                </Button>
                <Button type="button" variant="outline" size="sm" className="border-border/50" onClick={() => { setCsvText(CSV_TEMPLATE); parseCSV(CSV_TEMPLATE); }}>
                  Load Example
                </Button>
                <input ref={fileInputRef} type="file" accept=".csv,.txt" className="hidden" onChange={handleFileUpload} />
              </div>
              <textarea
                value={csvText}
                onChange={e => { setCsvText(e.target.value); parseCSV(e.target.value); }}
                placeholder="Paste CSV here..."
                rows={7}
                className="w-full rounded-lg border border-border/50 bg-secondary/30 p-3 text-sm font-mono resize-none focus:outline-none focus:ring-1 focus:ring-primary/50 placeholder:text-muted-foreground"
              />
              {csvError && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />{csvError}
                </div>
              )}
              {csvParsed.length > 0 && (
                <div className="rounded-lg border border-border/50 overflow-hidden">
                  <div className="bg-secondary/40 px-3 py-2 text-xs font-medium text-muted-foreground border-b border-border/50">
                    Preview — {csvParsed.length} charger{csvParsed.length !== 1 ? "s" : ""} detected
                  </div>
                  <div className="max-h-36 overflow-y-auto">
                    {csvParsed.slice(0, 10).map((row, i) => (
                      <div key={i} className="flex items-center gap-3 px-3 py-2 border-b border-border/30 last:border-0 text-sm">
                        <span className="font-mono font-medium text-foreground min-w-0 truncate">{row.id}</span>
                        {(row.location || row.locationname) && <span className="text-muted-foreground flex items-center gap-1 shrink-0 text-xs"><MapPin className="w-3 h-3" />{row.location ?? row.locationname}</span>}
                        {row.vendor && <span className="text-muted-foreground shrink-0 text-xs">{row.vendor} {row.model}</span>}
                      </div>
                    ))}
                    {csvParsed.length > 10 && <div className="px-3 py-2 text-xs text-muted-foreground">+{csvParsed.length - 10} more...</div>}
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={handleClose} className="border-border/50">Cancel</Button>
                <Button onClick={handleCsvSubmit} disabled={csvParsed.length === 0 || csvSubmitting}>
                  {csvSubmitting
                    ? <><Loader2 className="w-3.5 h-3.5 mr-2 animate-spin" />Importing...</>
                    : <>Import {csvParsed.length > 0 ? csvParsed.length : ""} Charger{csvParsed.length !== 1 ? "s" : ""}</>}
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ── Success step ──────────────────────────────────────────────────────────────

function SuccessStep({ ids, importResult, ocppUrl, copied, onCopy, onAddMore, onClose }: {
  ids: string[]; importResult: ImportResult | null; ocppUrl: string;
  copied: boolean; onCopy: (id: string) => void; onAddMore: () => void; onClose: () => void;
}) {
  return (
    <div className="space-y-5">
      {importResult && (
        <div className="grid grid-cols-3 gap-3">
          <StatBadge label="Created" value={importResult.created.length} color="success" />
          <StatBadge label="Skipped" value={importResult.skipped.length} color="warning" />
          <StatBadge label="Errors" value={importResult.errors.length} color="destructive" />
        </div>
      )}
      {ids.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-success" />
            <p className="text-sm font-medium text-foreground">
              {ids.length === 1 ? "Charger registered." : `${ids.length} chargers registered.`} Point them at your OCPP server:
            </p>
          </div>
          <div className="space-y-2">
            {ids.map(id => (
              <div key={id} className="flex items-center gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2.5">
                <Zap className="w-3.5 h-3.5 text-primary shrink-0" />
                <code className="text-xs font-mono text-primary flex-1 min-w-0 truncate">{ocppUrl}/{id}</code>
                <button onClick={() => onCopy(id)} className={cn("shrink-0 rounded p-1 text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors", copied && "text-success")} title="Copy URL">
                  {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            ))}
          </div>
          <div className="rounded-lg border border-border/40 bg-secondary/20 p-3 space-y-1.5">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Setup Instructions</p>
            <ol className="text-xs text-muted-foreground space-y-1 list-decimal list-inside">
              <li>In your charger's admin panel, set the OCPP Central System URL to the address above.</li>
              <li>Set OCPP version to <strong className="text-foreground">OCPP 1.6J</strong> (JSON over WebSocket).</li>
              <li>Set the Charge Point ID to match exactly what you registered here.</li>
              <li>Once connected, the charger appears as <strong className="text-foreground">Available</strong> in the dashboard.</li>
            </ol>
          </div>
        </div>
      )}
      {importResult?.skipped.length ? (
        <div className="rounded-lg border border-warning/20 bg-warning/5 p-3 text-xs text-warning">
          <strong>Skipped (already exist):</strong> {importResult.skipped.join(", ")}
        </div>
      ) : null}
      {importResult?.errors.length ? (
        <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive space-y-1">
          <strong>Errors:</strong>{importResult.errors.map((e, i) => <div key={i}>• {e}</div>)}
        </div>
      ) : null}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="outline" onClick={onAddMore} className="border-border/50">
          <Plus className="w-3.5 h-3.5 mr-1.5" />Add More
        </Button>
        <Button onClick={onClose}>Done <ChevronRight className="w-3.5 h-3.5 ml-1.5" /></Button>
      </div>
    </div>
  );
}

function StatBadge({ label, value, color }: { label: string; value: number; color: string }) {
  const colorMap: Record<string, string> = {
    success: "bg-success/10 text-success border-success/20",
    warning: "bg-warning/10 text-warning border-warning/20",
    destructive: "bg-destructive/10 text-destructive border-destructive/20",
  };
  return (
    <div className={cn("rounded-lg border p-3 text-center", colorMap[color] ?? "")}>
      <p className="text-2xl font-bold font-display">{value}</p>
      <p className="text-xs font-medium mt-0.5">{label}</p>
    </div>
  );
}
