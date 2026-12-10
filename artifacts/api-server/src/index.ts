import http from "http";
import net from "net";
import app from "./app";
import { initBessManager } from "./mqtt/bess-manager.js";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

async function runMigrations() {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS ocpp_log (
      id              SERIAL PRIMARY KEY,
      occurred_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      charge_point_id TEXT,
      category        TEXT NOT NULL,
      level           TEXT NOT NULL DEFAULT 'info',
      action          TEXT NOT NULL,
      message         TEXT NOT NULL,
      detail          TEXT
    )
  `);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ocpp_log_occurred_at  ON ocpp_log (occurred_at DESC)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ocpp_log_category     ON ocpp_log (category)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ocpp_log_charge_point ON ocpp_log (charge_point_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_ocpp_log_level        ON ocpp_log (level)`);
  console.log("[migrations] ocpp_log table ready");
}

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = http.createServer(app);

// Raw TCP tunnel for OCPP WebSocket connections.
// http-proxy drops frames silently; this approach copies bytes verbatim
// so the Go OCPP server receives the complete WebSocket stream intact.
server.on("upgrade", (req, socket, head) => {
  const rawUrl = req.url ?? "/";
  // Strip /ocpp prefix if present — Replit routes /ocpp/* to Express in production
  // but routes it to the Vite dev server (which proxies it) in development.
  const url = rawUrl.startsWith("/ocpp") ? rawUrl.slice(5) || "/" : rawUrl;
  const proto = req.headers["sec-websocket-protocol"] ?? "(none)";
  console.log(`[ws-proxy] upgrade → ${rawUrl} → ${url}  subprotocol: ${proto}`);

  socket.setNoDelay(true);
  socket.setKeepAlive(true, 10000);

  const target = net.connect({ host: "localhost", port: 9000 }, () => {
    // Rebuild and forward the original HTTP upgrade request to the Go server
    let rawReq = `${req.method} ${url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      rawReq += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    }
    rawReq += "\r\n";

    target.write(rawReq);
    if (head && head.length > 0) {
      console.log(`[ws-proxy] head bytes for ${url}: ${head.length}`);
      target.write(head);
    }

    // Bidirectional pipe — all WebSocket frames flow transparently
    target.pipe(socket);
    socket.pipe(target);
  });

  target.setNoDelay(true);
  target.setKeepAlive(true, 10000);

  target.on("error", (err) => {
    console.error(`[ws-proxy] target error for ${url}: ${err.message}`);
    socket.destroy();
  });

  socket.on("error", (err) => {
    if ((err as NodeJS.ErrnoException).code !== "ECONNRESET") {
      console.error(`[ws-proxy] client error for ${url}: ${err.message}`);
    }
    target.destroy();
  });

  socket.on("close", () => target.destroy());
  target.on("close", () => socket.destroy());
});

runMigrations()
  .then(() => {
    server.listen(port, () => {
      console.log(`Server listening on port ${port}`);
      initBessManager().catch(err => console.error("BessManager init failed:", err));
    });
  })
  .catch(err => {
    console.error("[migrations] Migration failed:", err);
    process.exit(1);
  });
