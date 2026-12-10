import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { chargePointTable, locationTable, ocppLogTable, sessionTable, telemetryTable } from "@workspace/db/schema";
import { asc, desc, eq, gte, lte, and, sql } from "drizzle-orm";

const router: IRouter = Router();

// ── Config ──────────────────────────────────────────────────────────────────

router.get("/v1/config", (req, res) => {
  // In dev: Replit routes / to the Vite server which proxies /ocpp/* to the Go OCPP server.
  // In prod: Express handles all WebSocket upgrades and strips the /ocpp prefix.
  // Either way, chargers connect via wss://<host>/ocpp/<chargePointId>.
  const host = process.env.REPLIT_DEV_DOMAIN
    ?? (process.env.NODE_ENV === "production" ? req.hostname : null);
  const ocppUrl = host
    ? `wss://${host}/ocpp`
    : `ws://localhost:9000`;
  res.json({ ocppUrl });
});

// ── Locations ────────────────────────────────────────────────────────────────

router.get("/v1/locations", async (_req, res) => {
  try {
    const locations = await db
      .select()
      .from(locationTable)
      .orderBy(locationTable.name);
    res.json(locations);
  } catch (err) {
    console.error("Error fetching locations:", err);
    res.status(500).json({ error: "Failed to fetch locations" });
  }
});

router.post("/v1/locations", async (req, res) => {
  try {
    const { name, address, city, country } = req.body as {
      name: string;
      address?: string;
      city?: string;
      country?: string;
    };
    if (!name?.trim()) {
      return res.status(400).json({ error: "Location name is required" });
    }
    const [location] = await db
      .insert(locationTable)
      .values({ name: name.trim(), address, city, country })
      .returning();
    res.status(201).json(location);
  } catch (err) {
    console.error("Error creating location:", err);
    res.status(500).json({ error: "Failed to create location" });
  }
});

// ── Chargers ─────────────────────────────────────────────────────────────────

router.get("/v1/chargers", async (_req, res) => {
  try {
    const chargers = await db
      .select()
      .from(chargePointTable)
      .orderBy(desc(chargePointTable.createdAt));
    res.json(chargers);
  } catch (err) {
    console.error("Error fetching chargers:", err);
    res.status(500).json({ error: "Failed to fetch chargers" });
  }
});

router.post("/v1/chargers", async (req, res) => {
  try {
    const { id, locationId, vendor, model } = req.body as {
      id: string;
      locationId?: number;
      vendor?: string;
      model?: string;
    };
    if (!id?.trim()) {
      return res.status(400).json({ error: "Charger ID is required" });
    }
    const [charger] = await db
      .insert(chargePointTable)
      .values({
        id: id.trim(),
        locationId: locationId ?? null,
        vendor: vendor?.trim() ?? null,
        model: model?.trim() ?? null,
        status: "Offline",
      })
      .returning();
    res.status(201).json(charger);
  } catch (err: any) {
    if (err?.code === "23505") {
      return res.status(409).json({ error: `Charger ID "${req.body.id}" already exists` });
    }
    console.error("Error creating charger:", err);
    res.status(500).json({ error: "Failed to create charger" });
  }
});

// Bulk import — accepts array of chargers; creates locations on the fly
router.post("/v1/chargers/import", async (req, res) => {
  try {
    const rows = req.body as Array<{
      id: string;
      locationName?: string;
      locationAddress?: string;
      locationCity?: string;
      locationCountry?: string;
      vendor?: string;
      model?: string;
    }>;

    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: "Expected a non-empty array of chargers" });
    }

    const results: { created: string[]; skipped: string[]; errors: string[] } = {
      created: [],
      skipped: [],
      errors: [],
    };

    // Cache location name → id to avoid duplicate inserts
    const locationCache: Record<string, number> = {};

    for (const row of rows) {
      const chargerId = row.id?.trim();
      if (!chargerId) {
        results.errors.push(`Row missing charger ID`);
        continue;
      }

      try {
        let locationId: number | null = null;

        if (row.locationName?.trim()) {
          const locName = row.locationName.trim();
          if (locationCache[locName] != null) {
            locationId = locationCache[locName];
          } else {
            // Try to find existing location first
            const existing = await db
              .select()
              .from(locationTable)
              .where(eq(locationTable.name, locName))
              .limit(1);

            if (existing.length > 0) {
              locationId = existing[0].id;
            } else {
              const [newLoc] = await db
                .insert(locationTable)
                .values({
                  name: locName,
                  address: row.locationAddress?.trim(),
                  city: row.locationCity?.trim(),
                  country: row.locationCountry?.trim(),
                })
                .returning();
              locationId = newLoc.id;
            }
            locationCache[locName] = locationId!;
          }
        }

        await db.insert(chargePointTable).values({
          id: chargerId,
          locationId,
          vendor: row.vendor?.trim() ?? null,
          model: row.model?.trim() ?? null,
          status: "Offline",
        });

        results.created.push(chargerId);
      } catch (err: any) {
        if (err?.code === "23505") {
          results.skipped.push(chargerId);
        } else {
          results.errors.push(`${chargerId}: ${err?.message ?? "unknown error"}`);
        }
      }
    }

    res.status(207).json(results);
  } catch (err) {
    console.error("Error in bulk import:", err);
    res.status(500).json({ error: "Bulk import failed" });
  }
});

// ── Charger detail (single charger + sessions + telemetry + logs + stats) ─────

router.get("/v1/chargers/:id", async (req, res) => {
  const { id } = req.params;
  try {
    const [charger] = await db.select().from(chargePointTable).where(eq(chargePointTable.id, id)).limit(1);
    if (!charger) return res.status(404).json({ error: "Charger not found" });

    const [sessions, telemetry, logs] = await Promise.all([
      db.select().from(sessionTable)
        .where(eq(sessionTable.chargePointId, id))
        .orderBy(desc(sessionTable.startTime))
        .limit(200),
      db.select().from(telemetryTable)
        .where(eq(telemetryTable.chargePointId, id))
        .orderBy(desc(telemetryTable.time))
        .limit(300),
      db.select().from(ocppLogTable)
        .where(eq(ocppLogTable.chargePointId, id))
        .orderBy(desc(ocppLogTable.occurredAt))
        .limit(200),
    ]);

    const totalSessions = sessions.length;
    const activeSessions = sessions.filter(s => s.status === "Active").length;
    const completedSessions = sessions.filter(s => s.status !== "Active").length;

    const totalEnergyWh = sessions.reduce((sum, s) => {
      if (s.meterStop != null && s.meterStart != null) return sum + (s.meterStop - s.meterStart);
      return sum;
    }, 0);

    const completedWithTimes = sessions.filter(s => s.endTime != null && s.startTime != null);
    const avgDurationSeconds = completedWithTimes.length
      ? Math.round(completedWithTimes.reduce((sum, s) => sum + (new Date(s.endTime!).getTime() - new Date(s.startTime!).getTime()), 0) / completedWithTimes.length / 1000)
      : null;

    const completedWithEnergy = sessions.filter(s => s.meterStop != null && s.meterStart != null);
    const avgEnergyKwh = completedWithEnergy.length
      ? completedWithEnergy.reduce((sum, s) => sum + (s.meterStop! - s.meterStart) / 1000, 0) / completedWithEnergy.length
      : null;

    res.json({
      charger,
      sessions,
      telemetry,
      logs,
      stats: {
        totalSessions,
        activeSessions,
        completedSessions,
        totalEnergyKwh: totalEnergyWh / 1000,
        avgDurationSeconds,
        avgEnergyKwh,
      },
    });
  } catch (err) {
    console.error("Error fetching charger detail:", err);
    res.status(500).json({ error: "Failed to fetch charger detail" });
  }
});

router.delete("/v1/chargers/:id", async (req, res) => {
  try {
    const { id } = req.params;
    // Remove child rows first (FK constraints, no CASCADE in schema)
    await db.delete(telemetryTable).where(eq(telemetryTable.chargePointId, id));
    await db.delete(sessionTable).where(eq(sessionTable.chargePointId, id));
    await db.delete(chargePointTable).where(eq(chargePointTable.id, id));
    res.status(204).send();
  } catch (err) {
    console.error("Error deleting charger:", err);
    res.status(500).json({ error: "Failed to delete charger" });
  }
});

// ── Telemetry ────────────────────────────────────────────────────────────────

router.get("/v1/chargers/:id/telemetry", async (req, res) => {
  try {
    const { id } = req.params;
    const limitParam = req.query["limit"];
    const limit = limitParam ? parseInt(String(limitParam), 10) : 20;

    const records = await db
      .select()
      .from(telemetryTable)
      .where(eq(telemetryTable.chargePointId, id))
      .orderBy(desc(telemetryTable.time))
      .limit(limit);

    res.json(records);
  } catch (err) {
    console.error("Error fetching telemetry:", err);
    res.status(500).json({ error: "Failed to fetch telemetry" });
  }
});

// ── Sessions ─────────────────────────────────────────────────────────────────

router.get("/v1/sessions", async (_req, res) => {
  try {
    const sessions = await db
      .select()
      .from(sessionTable)
      .orderBy(desc(sessionTable.createdAt))
      .limit(50);
    res.json(sessions);
  } catch (err) {
    console.error("Error fetching sessions:", err);
    res.status(500).json({ error: "Failed to fetch sessions" });
  }
});

// ── Session detail ───────────────────────────────────────────────────────────

router.get("/v1/sessions/:id", async (req, res) => {
  const sessionId = parseInt(req.params.id, 10);
  if (isNaN(sessionId)) return res.status(400).json({ error: "Invalid session ID" });

  try {
    const [session] = await db
      .select()
      .from(sessionTable)
      .where(eq(sessionTable.id, sessionId))
      .limit(1);

    if (!session) return res.status(404).json({ error: "Session not found" });

    const startTime = new Date(session.startTime);
    const endTime   = session.endTime ? new Date(session.endTime) : new Date();

    const [telemetry, events] = await Promise.all([
      db.select()
        .from(telemetryTable)
        .where(
          and(
            eq(telemetryTable.chargePointId, session.chargePointId),
            gte(telemetryTable.time, startTime),
            lte(telemetryTable.time, endTime),
          )
        )
        .orderBy(asc(telemetryTable.time)),
      db.select()
        .from(ocppLogTable)
        .where(
          and(
            eq(ocppLogTable.chargePointId, session.chargePointId),
            gte(ocppLogTable.occurredAt, startTime),
            lte(ocppLogTable.occurredAt, endTime),
          )
        )
        .orderBy(asc(ocppLogTable.occurredAt)),
    ]);

    const powerVals   = telemetry.filter(t => t.measurand === "Power.Active.Import").map(t => parseFloat(String(t.value)) / 1000);
    const socVals     = telemetry.filter(t => t.measurand === "SoC");
    const voltVals    = telemetry.filter(t => t.measurand === "Voltage");
    const currVals    = telemetry.filter(t => t.measurand === "Current.Import");
    const tempVals    = telemetry.filter(t => t.measurand === "Temperature").map(t => parseFloat(String(t.value)));

    const energyKwh   = session.meterStop != null ? (session.meterStop - session.meterStart) / 1000 : null;
    const durSeconds  = session.endTime
      ? Math.round((new Date(session.endTime).getTime() - new Date(session.startTime).getTime()) / 1000)
      : null;

    const avg = (arr: number[]) => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    const first = (arr: typeof socVals) => arr.length ? parseFloat(String(arr[0].value)) : null;
    const last  = (arr: typeof socVals) => arr.length ? parseFloat(String(arr[arr.length - 1].value)) : null;

    res.json({
      session,
      telemetry,
      events,
      stats: {
        energyKwh,
        durationSeconds: durSeconds,
        peakPowerKw:  powerVals.length ? Math.max(...powerVals) : null,
        avgPowerKw:   avg(powerVals),
        startSoc:     first(socVals),
        endSoc:       last(socVals),
        startVoltage: first(voltVals),
        endVoltage:   last(voltVals),
        startCurrent: first(currVals),
        endCurrent:   last(currVals),
        minTemp:      tempVals.length ? Math.min(...tempVals) : null,
        maxTemp:      tempVals.length ? Math.max(...tempVals) : null,
        avgTemp:      avg(tempVals),
      },
    });
  } catch (err) {
    console.error("GET /v1/sessions/:id error:", err);
    res.status(500).json({ error: "Failed to fetch session" });
  }
});

// ── Background offline watcher ───────────────────────────────────────────────

setInterval(async () => {
  try {
    await db.execute(
      sql`UPDATE charge_point SET status = 'Offline' WHERE last_seen < NOW() - INTERVAL '5 minutes' AND status != 'Offline'`
    );
  } catch (err) {
    console.error("Offline watcher error:", err);
  }
}, 60_000);

export default router;
