import { Router, IRouter } from "express";
import WebSocket from "ws";
import { randomUUID } from "crypto";

const router: IRouter = Router();

// ── In-memory job store ──────────────────────────────────────────────────────

export type SimStatus = "pending" | "running" | "done" | "error";

export interface SimJob {
  id: string;
  status: SimStatus;
  chargePointId: string;
  tick: number;
  totalTicks: number;
  socPct: number;
  powerKw: number;
  meterWh: number;
  tempC: number;
  log: string[];
  error?: string;
  startedAt: string;
  completedAt?: string;
}

const jobs = new Map<string, SimJob>();

// Prune jobs older than 30 min
setInterval(() => {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, job] of jobs) {
    if (new Date(job.startedAt).getTime() < cutoff) jobs.delete(id);
  }
}, 5 * 60 * 1000);

// ── OCPP 1.6 WebSocket client ────────────────────────────────────────────────

class OcppClient {
  private ws: WebSocket;
  private msgId = 0;
  private pending = new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private _connected = false;

  constructor(serverUrl: string, chargePointId: string) {
    this.ws = new WebSocket(`${serverUrl}/${chargePointId}`, ["ocpp1.6"]);
    this.ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as unknown[];
        if (msg[0] === 3) {
          const id = msg[1] as string;
          const p = this.pending.get(id);
          if (p) { p.resolve(msg[2]); this.pending.delete(id); }
        }
      } catch {}
    });
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once("open", () => { this._connected = true; resolve(); });
      this.ws.once("error", reject);
    });
  }

  request(action: string, payload: object): Promise<unknown> {
    const id = String(++this.msgId);
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout waiting for ${action}`));
      }, 10_000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timeout); resolve(v); },
        reject:  (e) => { clearTimeout(timeout); reject(e); },
      });
      this.ws.send(JSON.stringify([2, id, action, payload]));
    });
  }

  notify(action: string, payload: object): void {
    const id = String(++this.msgId);
    if (this._connected && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify([2, id, action, payload]));
    }
  }

  close(): void { this.ws.close(); }
}

// ── Helper: sleep ────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

// ── Simulation runner ────────────────────────────────────────────────────────

async function runSimulation(job: SimJob, params: SimParams): Promise<void> {
  const ocppUrl = "ws://localhost:9000";
  const cp = new OcppClient(ocppUrl, job.chargePointId);

  const log = (msg: string) => {
    job.log.push(msg);
    console.log(`[sim:${job.chargePointId}] ${msg}`);
  };

  try {
    job.status = "running";

    await cp.connect();
    log(`Connected to ${ocppUrl}/${job.chargePointId}`);
    await sleep(500);

    // BootNotification
    await cp.request("BootNotification", {
      chargePointVendor: params.vendor,
      chargePointModel: params.model,
    });
    log("BootNotification accepted");
    await sleep(1000);

    // Available
    cp.notify("StatusNotification", {
      connectorId: 1, errorCode: "NoError", status: "Available",
      timestamp: new Date().toISOString(),
    });
    await sleep(800);

    // StartTransaction
    const startResp = await cp.request("StartTransaction", {
      connectorId: 1,
      idTag: params.idTag,
      meterStart: params.meterStartWh,
      timestamp: new Date().toISOString(),
    }) as { transactionId: number };
    const txId = startResp.transactionId;
    log(`StartTransaction → txId=${txId}`);
    await sleep(500);

    // Charging
    cp.notify("StatusNotification", {
      connectorId: 1, errorCode: "NoError", status: "Charging",
      timestamp: new Date().toISOString(),
    });
    await sleep(500);

    // Compute tick parameters
    const powerW = params.powerKw * 1000;
    const energyToDeliverWh = params.energyKwh * 1000;
    const totalTicks = params.ticks;
    const energyPerTickWh = energyToDeliverWh / totalTicks;
    const tickSeconds = (energyPerTickWh * 3600) / powerW;
    const currentA = powerW / params.voltageV;

    job.totalTicks = totalTicks;
    let meterNow = params.meterStartWh;
    let soc = params.startSoC;
    let tempC = params.startTempC;
    const tempRise = (params.endTempC - params.startTempC) / totalTicks;

    log(`Charging: ${totalTicks} ticks × ${energyPerTickWh.toFixed(0)} Wh each = ${(energyToDeliverWh / 1000).toFixed(1)} kWh total`);

    for (let i = 1; i <= totalTicks; i++) {
      await sleep(params.tickRealMs);
      if (job.status === "error") return;

      meterNow += energyPerTickWh;
      soc = Math.min(100, soc + (energyPerTickWh / (params.batteryCapKwh * 1000)) * 100);
      tempC = Math.min(params.endTempC, tempC + tempRise);

      job.tick = i;
      job.socPct = soc;
      job.powerKw = params.powerKw;
      job.meterWh = meterNow;
      job.tempC = tempC;

      cp.notify("MeterValues", {
        connectorId: 1,
        transactionId: txId,
        meterValue: [{
          timestamp: new Date().toISOString(),
          sampledValue: [
            { value: String(Math.round(powerW)), measurand: "Power.Active.Import",              unit: "W",       context: "Sample.Periodic", format: "Raw" },
            { value: soc.toFixed(1),             measurand: "SoC",                             unit: "Percent", context: "Sample.Periodic", format: "Raw" },
            { value: String(params.voltageV),    measurand: "Voltage",                         unit: "V",       context: "Sample.Periodic", format: "Raw" },
            { value: currentA.toFixed(1),        measurand: "Current.Import",                  unit: "A",       context: "Sample.Periodic", format: "Raw" },
            { value: String(Math.round(meterNow)), measurand: "Energy.Active.Import.Register", unit: "Wh",      context: "Sample.Periodic", format: "Raw" },
            { value: tempC.toFixed(1),           measurand: "Temperature",                     unit: "Celsius", context: "Sample.Periodic", format: "Raw" },
          ],
        }],
      });

      log(`[${i}/${totalTicks}] SoC=${soc.toFixed(1)}% Meter=${meterNow.toFixed(0)}Wh Temp=${tempC.toFixed(1)}°C`);
    }

    // StopTransaction
    const meterStop = params.meterStartWh + Math.round(energyToDeliverWh);
    await cp.request("StopTransaction", {
      meterStop,
      timestamp: new Date().toISOString(),
      transactionId: txId,
      reason: "EVDisconnected",
    });
    log(`StopTransaction meterStop=${meterStop}`);
    await sleep(500);

    // Available again
    cp.notify("StatusNotification", {
      connectorId: 1, errorCode: "NoError", status: "Available",
      timestamp: new Date().toISOString(),
    });
    await sleep(500);

    log(`Simulation complete — ${(energyToDeliverWh / 1000).toFixed(1)} kWh delivered`);
    job.status = "done";
    job.completedAt = new Date().toISOString();
  } catch (err) {
    job.status = "error";
    job.error = err instanceof Error ? err.message : String(err);
    job.completedAt = new Date().toISOString();
    log(`Error: ${job.error}`);
  } finally {
    cp.close();
  }
}

// ── Preset profiles ──────────────────────────────────────────────────────────

interface SimParams {
  chargePointId: string;
  vendor: string;
  model: string;
  idTag: string;
  powerKw: number;
  voltageV: number;
  energyKwh: number;
  batteryCapKwh: number;
  startSoC: number;
  meterStartWh: number;
  ticks: number;
  tickRealMs: number;
  startTempC: number;
  endTempC: number;
}

// Two fixed demo chargers that simulations always reuse (ON CONFLICT DO UPDATE in Go server)
export const DEMO_CHARGERS = [
  { id: "DEMO-AC-001",  label: "Demo AC  (DEMO-AC-001)" },
  { id: "DEMO-DC-001",  label: "Demo DC  (DEMO-DC-001)" },
] as const;

const PRESETS: Record<string, Partial<SimParams>> = {
  "ev-car": {
    chargePointId: "DEMO-AC-001",
    vendor: "SimVendor", model: "SimModel-EV50",
    idTag: "RFID-SIM-001",
    powerKw: 7.2, voltageV: 230,
    energyKwh: 20, batteryCapKwh: 50,
    startSoC: 20, meterStartWh: 0,
    ticks: 12, tickRealMs: 1500,
    startTempC: 24, endTempC: 38,
  },
  "volvo-a40": {
    chargePointId: "DEMO-DC-001",
    vendor: "Volvo Trucks", model: "A40 Electric",
    idTag: "RFID-MINING-V40",
    powerKw: 350, voltageV: 750,
    energyKwh: 150, batteryCapKwh: 300,
    startSoC: 15, meterStartWh: 1234567,
    ticks: 10, tickRealMs: 1500,
    startTempC: 28, endTempC: 52,
  },
  "dc-fast": {
    chargePointId: "DEMO-DC-001",
    vendor: "FastCharge", model: "FC-150DC",
    idTag: "RFID-FAST-001",
    powerKw: 150, voltageV: 400,
    energyKwh: 60, batteryCapKwh: 100,
    startSoC: 10, meterStartWh: 50000,
    ticks: 12, tickRealMs: 1500,
    startTempC: 25, endTempC: 45,
  },
  "custom": {
    chargePointId: "DEMO-AC-001",
  },
};

// ── Routes ───────────────────────────────────────────────────────────────────

router.get("/v1/simulate/presets", (_req, res) => {
  res.json(Object.keys(PRESETS).filter(k => k !== "custom"));
});

router.post("/v1/simulate", (req, res) => {
  const body = req.body as Record<string, unknown>;
  const preset = String(body.preset ?? "ev-car");
  const base: Partial<SimParams> = PRESETS[preset] ?? PRESETS["ev-car"]!;

  const params: SimParams = {
    chargePointId: String(body.chargePointId ?? base.chargePointId ?? "DEMO-AC-001"),
    vendor:        String(body.vendor        ?? base.vendor        ?? "SimVendor"),
    model:         String(body.model         ?? base.model         ?? "SimModel"),
    idTag:         String(body.idTag         ?? base.idTag         ?? "RFID-SIM"),
    powerKw:       Number(body.powerKw       ?? base.powerKw       ?? 7.2),
    voltageV:      Number(body.voltageV      ?? base.voltageV      ?? 230),
    energyKwh:     Number(body.energyKwh     ?? base.energyKwh     ?? 20),
    batteryCapKwh: Number(body.batteryCapKwh ?? base.batteryCapKwh ?? 50),
    startSoC:      Number(body.startSoC      ?? base.startSoC      ?? 20),
    meterStartWh:  Number(body.meterStartWh  ?? base.meterStartWh  ?? 0),
    ticks:         Math.min(30, Math.max(3, Number(body.ticks ?? base.ticks ?? 12))),
    tickRealMs:    Math.min(5000, Math.max(500, Number(body.tickRealMs ?? base.tickRealMs ?? 1500))),
    startTempC:    Number(body.startTempC    ?? base.startTempC    ?? 25),
    endTempC:      Number(body.endTempC      ?? base.endTempC      ?? 40),
  };

  const jobId = randomUUID();
  const job: SimJob = {
    id: jobId,
    status: "pending",
    chargePointId: params.chargePointId,
    tick: 0,
    totalTicks: params.ticks,
    socPct: params.startSoC,
    powerKw: params.powerKw,
    meterWh: params.meterStartWh,
    tempC: params.startTempC,
    log: [],
    startedAt: new Date().toISOString(),
  };
  jobs.set(jobId, job);

  // Run simulation in the background (non-blocking)
  void runSimulation(job, params);

  res.status(202).json({ jobId, chargePointId: params.chargePointId });
});

router.get("/v1/simulate/:jobId", (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: "Job not found" });
  res.json(job);
});

export default router;
