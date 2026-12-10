import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";
import {
  Copy, CheckCircle2, Wifi, ChevronRight,
  Info, AlertCircle, ChevronDown
} from "lucide-react";
import type { ChargePoint } from "@workspace/api-client-react/src/generated/api.schemas";

interface ConnectGuideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chargerId?: string;
  chargerVendor?: string | null;
  chargerModel?: string | null;
  ocppBaseUrl?: string;
  chargers?: ChargePoint[];
}

type BrandId = "alpitronic" | "ekoenergetyka" | "autel" | "zaptec";

interface Brand {
  id: BrandId;
  name: string;
  models: string;
  color: string;
  steps: (params: { fullUrl: string; baseUrl: string; chargerId: string }) => Step[];
}

interface Step {
  title: string;
  detail: string;
  value?: string;
  note?: string;
  warning?: string;
}

const BRANDS: Brand[] = [
  {
    id: "alpitronic",
    name: "Alpitronic",
    models: "HYC400, HYC300, HYC200, Hypercharger",
    color: "text-blue-400",
    steps: ({ baseUrl, chargerId }) => [
      {
        title: "Open the charger's web interface",
        detail: "Connect to the same network as the charger and navigate to its IP address in a browser. Alternatively, use the physical display touchscreen → Settings.",
      },
      {
        title: "Go to Backend Settings",
        detail: "Navigate to: Settings → Backend → OCPP Backend",
      },
      {
        title: 'Set "Backend URL"',
        detail: "Enter the OCPP server address without the charger ID:",
        value: baseUrl,
        note: "Alpitronic uses WSS (secure WebSocket). Make sure TLS is not enforcing certificate verification if using a dev domain.",
      },
      {
        title: 'Set "Charge Point Identity" (CPID)',
        detail: "This must exactly match the ID you registered in the dashboard:",
        value: chargerId,
        warning: "The CPID is case-sensitive and must be identical to what you registered.",
      },
      {
        title: "Set OCPP version to 1.6J",
        detail: 'In the OCPP settings, select "OCPP 1.6" with JSON/WebSocket transport (sometimes shown as "OCPP-J 1.6" or "OCPP 1.6 JSON").',
      },
      {
        title: "Save and reboot",
        detail: "Save the configuration and reboot the charger. It will attempt to connect within 30–60 seconds. Once connected, the dashboard status changes to Available.",
      },
    ],
  },
  {
    id: "ekoenergetyka",
    name: "Ekoenergetyka",
    models: "Quantum 50/100/150/300/400, C-Series AC",
    color: "text-emerald-400",
    steps: ({ baseUrl, chargerId }) => [
      {
        title: "Connect to the charger's local network",
        detail: "Plug an Ethernet cable into the charger's LAN port (or join its Wi-Fi if enabled). The charger's IP address is shown on the display under Settings → Network, or check your DHCP server for a lease.",
      },
      {
        title: "Open the web interface",
        detail: "In a browser, navigate to the charger's IP address (e.g. http://192.168.0.100). Login credentials are printed on the charger's label — typically a unique username and password per unit. If unknown, contact Ekoenergetyka support for the service password.",
        note: "Some firmware versions use http:// for the admin UI even when OCPP uses wss://. Accept any browser TLS warning for the admin panel only.",
      },
      {
        title: "Navigate to OCPP / Backend settings",
        detail: "Go to: Configuration → OCPP Settings (older firmware: System → Backend Configuration or Network → OCPP).",
      },
      {
        title: 'Set "Central System URI" (or "Server URL")',
        detail: "Ekoenergetyka Quantum uses the base server URL — the charger ID is supplied in the separate field below, not in this URL:",
        value: baseUrl,
        warning: 'Do not append the charger ID here. Leave the path as-is (e.g. "wss://domain:9000"). The station ID field below completes the connection path.',
      },
      {
        title: 'Set "Station ID" / "Charge Point ID"',
        detail: "This must exactly match the ID registered in the dashboard:",
        value: chargerId,
        note: "On Quantum firmware v4+, this field is labelled \"Station ID\". On older C-Series firmware it may be \"Charge Point Identity\" or \"CPID\".",
      },
      {
        title: 'Set OCPP version to "OCPP 1.6 JSON"',
        detail: 'In the protocol selector, choose "OCPP 1.6" and set transport to "JSON" or "WebSocket". Do not select SOAP.',
      },
      {
        title: "Configure TLS (Quantum series)",
        detail: "Navigate to Configuration → Security → TLS. If the server certificate is issued by a public CA (e.g. Let's Encrypt), no extra action is needed. If you see a TLS handshake error in the dashboard logs, you may need to upload the server's CA certificate here or temporarily disable certificate verification for testing.",
      },
      {
        title: "Save and reboot",
        detail: "Click Save / Apply. The charger will restart the OCPP client. After 30–60 seconds the dashboard status changes from Offline to Available. You can monitor the connection under Diagnostics → OCPP Log in the charger UI.",
      },
    ],
  },
  {
    id: "autel",
    name: "Autel",
    models: "MaxiCharger DC Fast, MaxiCharger AC, MaxiCharger Commercial",
    color: "text-orange-400",
    steps: ({ fullUrl, baseUrl, chargerId }) => [
      {
        title: "Access the charger's local web interface",
        detail: "Connect a laptop or phone to the same LAN as the charger (or directly to its Ethernet/Wi-Fi). Navigate to the charger's IP address in a browser. Default credentials are printed on the unit label — typically admin / admin or a serial-based password.",
      },
      {
        title: "Navigate to Network / OCPP settings",
        detail: "Go to: Settings → Network Settings → OCPP, or Configuration → OCPP Server depending on firmware version.",
      },
      {
        title: 'Set "OCPP Central System URL"',
        detail: "Autel MaxiCharger DC units embed the Charge Point ID in the URL path. Use the full URL:",
        value: fullUrl,
        note: "On MaxiCharger AC (wallbox) firmware, the URL field may be the base URL only — if so use the base URL below and set the Station ID separately.",
      },
      {
        title: 'Set "Station ID" / "Charge Point Identity"',
        detail: "If the firmware shows a separate Station ID or Charge Point Identity field, enter:",
        value: chargerId,
        warning: "Case-sensitive — must match exactly what is registered in the dashboard.",
      },
      {
        title: 'Set OCPP version to "OCPP 1.6J"',
        detail: 'In the protocol field, select "OCPP 1.6" and ensure transport is "JSON / WebSocket". Avoid the SOAP option.',
      },
      {
        title: "Configure TLS (DC Fast chargers)",
        detail: "Autel DC chargers require a valid TLS certificate for WSS connections. Navigate to Settings → Security → Certificate and verify the server certificate chain is trusted, or upload the CA certificate if using a custom domain.",
      },
      {
        title: "Save and reconnect",
        detail: "Click Save / Apply. The charger resets its OCPP client and attempts to connect within 30–60 seconds. The dashboard status updates to Available once the BootNotification is received.",
      },
    ],
  },
  {
    id: "zaptec",
    name: "Zaptec",
    models: "Zaptec Go, Zaptec Pro",
    color: "text-cyan-400",
    steps: ({ baseUrl, chargerId }) => [
      {
        title: "Find your charger's serial number",
        detail: "The OCPP Charge Point ID for Zaptec is the charger's serial number. Find it on the label inside the charger cover, on the box, or in the Zaptec app under Charger → Details. It typically starts with ZAP (e.g. ZAP000123).",
        note: "Use this serial number as the Charger ID when registering the charger in the dashboard. If you already registered it with a different ID, update accordingly.",
      },
      {
        title: "Register the charger in this dashboard",
        detail: 'Click "Add Charger" → Single Charger. Enter the serial number as the Charger ID and set Location to "Home". Click Register — then return here for the next steps.',
      },
      {
        title: "Open the Zaptec Portal",
        detail: "Log in at my.zaptec.com. In the left sidebar, select your installation, then go to Chargers → select your charger.",
      },
      {
        title: "Navigate to OCPP Settings",
        detail: "Go to: Settings → OCPP (or Configuration → External OCPP depending on your firmware). Enable the toggle for 'External OCPP backend' or 'Use custom backend'.",
      },
      {
        title: 'Set "Backend URL"',
        detail: "Zaptec uses the base server URL — the serial number is sent automatically as the Charge Point ID:",
        value: baseUrl,
        note: "Do not append the charger serial number to this URL. Zaptec supplies it separately.",
      },
      {
        title: "Confirm Charge Point ID",
        detail: "Verify the OCPP Charge Point ID shown in the portal matches what you registered in the dashboard:",
        value: chargerId,
        warning: "This must match exactly. If Zaptec pre-fills it with the serial number and you registered a different ID, you will need to update the dashboard registration.",
      },
      {
        title: 'Set OCPP version to "1.6J"',
        detail: 'Select "OCPP 1.6" and ensure the transport is "JSON / WebSocket". Zaptec supports OCPP 1.6J natively.',
      },
      {
        title: "Save and verify",
        detail: "Click Save. Within 60 seconds the charger reconnects and the dashboard status changes to Available. On the Zaptec portal, a green dot confirms the backend connection is active.",
      },
    ],
  },
];

function guessDefaultBrand(vendor?: string | null): BrandId {
  const v = (vendor ?? "").toLowerCase();
  if (v.includes("alpitronic") || v.includes("hyc") || v.includes("hypercharger")) return "alpitronic";
  if (v.includes("ekoenerg") || v.includes("quantum") || v.includes("ekoenergetyka")) return "ekoenergetyka";
  if (v.includes("autel") || v.includes("maxicharger")) return "autel";
  if (v.includes("zaptec")) return "zaptec";
  return "alpitronic";
}

export function ConnectGuideDialog({
  open, onOpenChange, chargerId = "", chargerVendor, chargerModel, ocppBaseUrl = "", chargers,
}: ConnectGuideDialogProps) {
  const fromMenu = !!chargers;
  const [selectedId, setSelectedId] = useState(chargerId || chargers?.[0]?.id || "");
  const [customId, setCustomId] = useState("");

  const activeId = fromMenu
    ? (selectedId === "__custom" ? customId : selectedId)
    : chargerId;
  const selectedCharger = chargers?.find(c => c.id === selectedId);
  const activeVendor = fromMenu ? (selectedCharger?.vendor ?? chargerVendor) : chargerVendor;

  const fullUrl = `${ocppBaseUrl}/${activeId}`;
  const defaultBrand = guessDefaultBrand(activeVendor);
  const [brand, setBrand] = useState<BrandId>(defaultBrand);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedId(chargerId || chargers?.[0]?.id || "");
      setCustomId("");
      setBrand(guessDefaultBrand(chargerVendor ?? chargers?.[0]?.vendor));
    }
  }, [open, chargerId, chargerVendor, chargers]);

  function copy(text: string, key: string) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onClose={() => onOpenChange(false)} className="max-w-2xl max-h-[90vh] overflow-y-auto bg-card border-border/50">
        <DialogHeader>
          <DialogTitle className="font-display font-bold text-xl flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center">
              <Wifi className="w-4 h-4 text-primary" />
            </div>
            {fromMenu ? "Setup Guides" : `Connect Hardware: ${activeId}`}
          </DialogTitle>
          <p className="text-sm text-muted-foreground mt-1">
            {fromMenu
              ? "Select a charger and brand to see the step-by-step connection guide."
              : `Step-by-step guide to configure${activeVendor ? ` your ${activeVendor}${chargerModel ? ` ${chargerModel}` : ""}` : " your charger"} to connect to this OCPP server.`}
          </p>
        </DialogHeader>

        {/* Charger picker — shown only when opened from the header menu */}
        {fromMenu && (
          <div className="rounded-lg border border-border/50 bg-secondary/30 p-4 space-y-3">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Select charger</p>
            <div className="relative">
              <select
                value={selectedId}
                onChange={e => {
                  setSelectedId(e.target.value);
                  const c = chargers?.find(x => x.id === e.target.value);
                  if (c) setBrand(guessDefaultBrand(c.vendor));
                }}
                className="w-full appearance-none rounded-md border border-border/50 bg-secondary/50 px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary pr-8"
              >
                {chargers && chargers.length > 0
                  ? chargers.map(c => (
                    <option key={c.id} value={c.id}>{c.id}{c.vendor ? ` — ${c.vendor}` : ""}</option>
                  ))
                  : null}
                <option value="__custom">Enter charger ID manually…</option>
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            </div>
            {selectedId === "__custom" && (
              <input
                type="text"
                placeholder="Your charger ID (e.g. ZAP000123)"
                value={customId}
                onChange={e => setCustomId(e.target.value)}
                className="w-full rounded-md border border-border/50 bg-secondary/50 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
              />
            )}
          </div>
        )}

        {/* Connection URLs at a glance */}
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 space-y-2">
          <p className="text-xs font-semibold text-primary uppercase tracking-wider">OCPP Connection Details</p>
          <div className="grid grid-cols-1 gap-2">
            <CopyRow label="Full URL (base + charger ID)" value={fullUrl} onCopy={() => copy(fullUrl, "full")} copied={copied === "full"} />
            <CopyRow label="Base server URL" value={ocppBaseUrl} onCopy={() => copy(ocppBaseUrl, "base")} copied={copied === "base"} />
            <CopyRow label="Charge Point ID" value={activeId} onCopy={() => copy(activeId, "id")} copied={copied === "id"} />
          </div>
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Info className="w-3 h-3 shrink-0" />
            Protocol: <strong className="text-foreground">OCPP 1.6J</strong> (JSON over WebSocket, secure WSS)
          </p>
        </div>

        {/* Brand tabs */}
        <Tabs value={brand} onValueChange={v => setBrand(v as BrandId)}>
          <p className="text-xs font-medium text-muted-foreground mb-2">Select your charger brand:</p>
          <TabsList className="w-full grid grid-cols-2 sm:grid-cols-4 bg-secondary/50 rounded-xl h-auto p-1 gap-1 mb-5">
            {BRANDS.map(b => (
              <TabsTrigger key={b.id} value={b.id} className="rounded-lg text-xs px-2 py-1.5 h-auto whitespace-normal text-center leading-tight">
                {b.name}
              </TabsTrigger>
            ))}
          </TabsList>

          {BRANDS.map(b => {
            const bFullUrl = `${ocppBaseUrl}/${activeId}`;
            const bSteps = b.steps({ fullUrl: bFullUrl, baseUrl: ocppBaseUrl, chargerId: activeId });
            return (
              <TabsContent key={b.id} value={b.id} className="space-y-3 mt-0">
                <p className="text-xs text-muted-foreground">{b.models}</p>
                <ol className="space-y-3">
                  {bSteps.map((step, i) => (
                    <li key={i} className="flex gap-3">
                      <div className="flex-shrink-0 w-6 h-6 rounded-full bg-secondary border border-border/50 flex items-center justify-center text-xs font-bold text-muted-foreground mt-0.5">
                        {i + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground">{step.title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{step.detail}</p>
                        {step.value && (
                          <div className="mt-2 flex items-center gap-2 rounded-lg border border-border/50 bg-secondary/30 px-3 py-2">
                            <code className="text-xs font-mono text-foreground flex-1 min-w-0 break-all">{step.value}</code>
                            <button
                              onClick={() => copy(step.value!, `step-${i}`)}
                              className={cn("shrink-0 p-1 rounded hover:bg-secondary transition-colors text-muted-foreground", copied === `step-${i}` && "text-success")}
                              title="Copy"
                            >
                              {copied === `step-${i}` ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        )}
                        {step.note && (
                          <div className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground bg-secondary/30 rounded-md px-2.5 py-1.5 border border-border/40">
                            <Info className="w-3 h-3 shrink-0 mt-0.5 text-primary" />{step.note}
                          </div>
                        )}
                        {step.warning && (
                          <div className="mt-2 flex items-start gap-1.5 text-xs text-warning bg-warning/5 rounded-md px-2.5 py-1.5 border border-warning/20">
                            <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />{step.warning}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </TabsContent>
            );
          })}
        </Tabs>

        <div className="flex justify-end pt-2">
          <Button onClick={() => onOpenChange(false)}>
            Done <ChevronRight className="w-3.5 h-3.5 ml-1.5" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CopyRow({ label, value, onCopy, copied }: { label: string; value: string; onCopy: () => void; copied: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground w-36 shrink-0">{label}</span>
      <div className="flex-1 flex items-center gap-2 rounded border border-primary/20 bg-primary/5 px-2.5 py-1.5 min-w-0">
        <code className="text-xs font-mono text-primary flex-1 truncate">{value}</code>
        <button
          onClick={onCopy}
          className={cn("shrink-0 p-0.5 rounded transition-colors text-primary/60 hover:text-primary", copied && "text-success hover:text-success")}
          title="Copy"
        >
          {copied ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
