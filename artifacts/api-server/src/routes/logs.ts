import { Router } from "express";
import { db } from "@workspace/db";
import { sql, desc, and, eq, inArray } from "drizzle-orm";
import { ocppLogTable } from "@workspace/db/schema";

const router = Router();

router.get("/v1/logs", async (req, res) => {
  const {
    category,
    level,
    chargePointId,
    action,
    limit: limitQ = "100",
    offset: offsetQ = "0",
  } = req.query as Record<string, string>;

  const limit  = Math.min(Math.max(parseInt(limitQ, 10) || 100, 1), 500);
  const offset = Math.max(parseInt(offsetQ, 10) || 0, 0);

  const conditions = [];

  if (category && category !== "all") {
    const cats = category.split(",").map(c => c.trim()).filter(Boolean);
    if (cats.length === 1) {
      conditions.push(eq(ocppLogTable.category, cats[0]));
    } else if (cats.length > 1) {
      conditions.push(inArray(ocppLogTable.category, cats));
    }
  }

  if (level && level !== "all") {
    conditions.push(eq(ocppLogTable.level, level));
  }

  if (chargePointId && chargePointId !== "all") {
    conditions.push(eq(ocppLogTable.chargePointId, chargePointId));
  }

  if (action) {
    conditions.push(eq(ocppLogTable.action, action));
  }

  try {
    const where = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, countResult] = await Promise.all([
      db
        .select()
        .from(ocppLogTable)
        .where(where)
        .orderBy(desc(ocppLogTable.occurredAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`COUNT(*)` })
        .from(ocppLogTable)
        .where(where),
    ]);

    res.json({
      logs: rows,
      total: Number(countResult[0]?.count ?? 0),
      limit,
      offset,
    });
  } catch (err) {
    console.error("GET /v1/logs error:", err);
    res.status(500).json({ error: "Failed to fetch logs" });
  }
});

router.get("/v1/logs/stats", async (_req, res) => {
  try {
    const [categoryStats, recentErrors] = await Promise.all([
      db.execute(sql`
        SELECT category, level, COUNT(*) as count
        FROM ocpp_log
        WHERE occurred_at > NOW() - INTERVAL '24 hours'
        GROUP BY category, level
        ORDER BY count DESC
      `),
      db
        .select()
        .from(ocppLogTable)
        .where(eq(ocppLogTable.level, "error"))
        .orderBy(desc(ocppLogTable.occurredAt))
        .limit(5),
    ]);

    res.json({
      last24h: categoryStats.rows,
      recentErrors,
    });
  } catch (err) {
    console.error("GET /v1/logs/stats error:", err);
    res.status(500).json({ error: "Failed to fetch log stats" });
  }
});

router.delete("/v1/logs", async (req, res) => {
  const { category, olderThanDays } = req.query as Record<string, string>;

  try {
    let query = sql`DELETE FROM ocpp_log WHERE 1=1`;
    if (category && category !== "all") {
      query = sql`DELETE FROM ocpp_log WHERE category = ${category}`;
    }
    if (olderThanDays) {
      const days = parseInt(olderThanDays, 10);
      if (!isNaN(days) && days > 0) {
        await db.execute(
          sql`DELETE FROM ocpp_log WHERE occurred_at < NOW() - INTERVAL '${sql.raw(String(days))} days'`
        );
        return res.json({ ok: true, message: `Deleted logs older than ${days} days` });
      }
    }
    await db.execute(query);
    res.json({ ok: true });
  } catch (err) {
    console.error("DELETE /v1/logs error:", err);
    res.status(500).json({ error: "Failed to delete logs" });
  }
});

export default router;
