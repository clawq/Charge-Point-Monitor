import { Router } from "express";
import { db } from "@workspace/db";
import { bessSystemTable, bessTelemetryTable } from "@workspace/db/schema";
import { eq, desc } from "drizzle-orm";
import { connectBess, disconnectBess, getBessState } from "../mqtt/bess-manager.js";

const router = Router();

router.get("/v1/bess", async (_req, res) => {
  try {
    const systems = await db.select().from(bessSystemTable).orderBy(bessSystemTable.createdAt);
    const withState = systems.map(s => ({ ...s, live: getBessState(s.id) }));
    res.json(withState);
  } catch (err) {
    console.error("GET /v1/bess error:", err);
    res.status(500).json({ error: "Failed to fetch BESS systems" });
  }
});

router.post("/v1/bess", async (req, res) => {
  const {
    name, host, port, unitId, pollIntervalMs,
    regSoc, regPower, regVoltage, regCurrent, regTemp,
    scaleFactor, capacityKwh,
  } = req.body as Record<string, string | number | undefined>;

  if (!name || !host) {
    return res.status(400).json({ error: "name and host are required" });
  }

  const int = (v: unknown) => (v !== undefined && v !== "" ? parseInt(String(v), 10) : undefined);
  const float = (v: unknown) => (v !== undefined && v !== "" ? parseFloat(String(v)) : undefined);

  try {
    const [system] = await db.insert(bessSystemTable).values({
      name: String(name),
      host: String(host),
      port: int(port) ?? 502,
      unitId: int(unitId) ?? 1,
      pollIntervalMs: int(pollIntervalMs) ?? 5000,
      regSoc: int(regSoc) ?? null,
      regPower: int(regPower) ?? null,
      regVoltage: int(regVoltage) ?? null,
      regCurrent: int(regCurrent) ?? null,
      regTemp: int(regTemp) ?? null,
      scaleFactor: int(scaleFactor) ?? 10,
      capacityKwh: float(capacityKwh) ?? null,
    }).returning();

    connectBess(system);
    res.status(201).json({ ...system, live: getBessState(system.id) });
  } catch (err) {
    console.error("POST /v1/bess error:", err);
    res.status(500).json({ error: "Failed to create BESS system" });
  }
});

router.get("/v1/bess/:id", async (req, res) => {
  const bessId = parseInt(req.params.id ?? "", 10);
  if (isNaN(bessId)) return res.status(400).json({ error: "Invalid id" });

  try {
    const [system] = await db.select().from(bessSystemTable).where(eq(bessSystemTable.id, bessId));
    if (!system) return res.status(404).json({ error: "BESS system not found" });
    res.json({ ...system, live: getBessState(bessId) });
  } catch (err) {
    console.error("GET /v1/bess/:id error:", err);
    res.status(500).json({ error: "Failed to fetch BESS system" });
  }
});

router.delete("/v1/bess/:id", async (req, res) => {
  const bessId = parseInt(req.params.id ?? "", 10);
  if (isNaN(bessId)) return res.status(400).json({ error: "Invalid id" });

  try {
    disconnectBess(bessId);
    await db.delete(bessSystemTable).where(eq(bessSystemTable.id, bessId));
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /v1/bess/:id error:", err);
    res.status(500).json({ error: "Failed to delete BESS system" });
  }
});

router.get("/v1/bess/:id/telemetry", async (req, res) => {
  const bessId = parseInt(req.params.id ?? "", 10);
  if (isNaN(bessId)) return res.status(400).json({ error: "Invalid id" });

  const limit = Math.min(parseInt((req.query.limit as string) || "100", 10), 500);

  try {
    const rows = await db.select().from(bessTelemetryTable)
      .where(eq(bessTelemetryTable.bessId, bessId))
      .orderBy(desc(bessTelemetryTable.recordedAt))
      .limit(limit);
    res.json(rows);
  } catch (err) {
    console.error("GET /v1/bess/:id/telemetry error:", err);
    res.status(500).json({ error: "Failed to fetch BESS telemetry" });
  }
});

export default router;
