/**
 * BESS Modbus TCP Simulator
 * Simulates a 300 kWh Battery Energy Storage System
 * cycling between charging (+75 kW) and discharging (−75 kW).
 *
 * Modbus TCP port : 1502  (non-privileged)
 * Scale factor    : 10  (raw register value ÷ 10 = real value)
 *
 * Register map (Holding Registers, Function Code 0x03):
 *   100  SOC           0–1000  (÷10 = 0–100 %)
 *   101  Power kW      signed  (÷10, + = charging, − = discharging)
 *   102  Voltage V     unsigned (÷10)
 *   103  Current A     signed  (÷10)
 *   104  Temperature   signed  (÷10, °C)
 */

import net from "net";

const MODBUS_PORT  = parseInt(process.env.BESS_SIM_PORT ?? "1502", 10);
const API_BASE     = process.env.API_BASE ?? "http://localhost:8080";
const BESS_NAME    = "Simulated BESS 300 kWh";
const CAPACITY_KWH = 300;
const CHARGE_KW    = 75;        // positive = charging
const DISCHARGE_KW = -75;       // negative = discharging
const VOLTAGE_NOM  = 600;       // nominal DC bus voltage (V)
const TEMP_IDLE    = 25.0;
const SIM_SPEED    = 150;       // simulation runs 150× real time
const UPDATE_MS    = 1000;      // internal state update interval

// ── Simulation state ──────────────────────────────────────────────────────────
let soc     = 50.0;   // %  (15–95 operating window)
let mode    = "charging";  // "charging" | "discharging"
let powerKw = CHARGE_KW;

// ── Registers ─────────────────────────────────────────────────────────────────
const REG = new Map();

function toUint16(v) { return v < 0 ? v + 65536 : v; }

function updateState() {
  const dtH = (UPDATE_MS / 1000) * SIM_SPEED / 3600;

  // SOC change: ΔkWh / capacity × 100 %
  soc += (powerKw * dtH / CAPACITY_KWH) * 100;

  if (mode === "charging" && soc >= 95) {
    soc  = 95;
    mode = "discharging";
    powerKw = DISCHARGE_KW;
    console.log(`[sim] ↓ Switching to DISCHARGING  SOC=${soc.toFixed(1)}%`);
  } else if (mode === "discharging" && soc <= 15) {
    soc  = 15;
    mode = "charging";
    powerKw = CHARGE_KW;
    console.log(`[sim] ↑ Switching to CHARGING  SOC=${soc.toFixed(1)}%`);
  }

  soc = Math.max(0, Math.min(100, soc));

  const currentA = (powerKw * 1000) / VOLTAGE_NOM;
  const voltageV = VOLTAGE_NOM + (Math.random() - 0.5) * 2;
  const temp     = TEMP_IDLE + Math.abs(powerKw) * 0.027 + (Math.random() - 0.5) * 0.3;

  REG.set(100, Math.round(soc * 10));
  REG.set(101, toUint16(Math.round(powerKw * 10)));
  REG.set(102, Math.round(voltageV * 10));
  REG.set(103, toUint16(Math.round(currentA * 10)));
  REG.set(104, toUint16(Math.round(temp * 10)));
}

function readReg(addr) { return REG.get(addr) ?? 0; }

// ── Modbus TCP framing ────────────────────────────────────────────────────────
function handleRequest(buf) {
  if (buf.length < 12) return null;

  const txId   = buf.readUInt16BE(0);
  const unitId = buf[6];
  const fc     = buf[7];

  if (fc !== 0x03) {
    // Exception: illegal function
    const err = Buffer.alloc(9);
    err.writeUInt16BE(txId, 0);
    err.writeUInt16BE(0, 2);
    err.writeUInt16BE(3, 4);
    err[6] = unitId;
    err[7] = fc | 0x80;
    err[8] = 0x01;
    return err;
  }

  const startAddr = buf.readUInt16BE(8);
  const count     = buf.readUInt16BE(10);

  const byteCount  = count * 2;
  const resp       = Buffer.alloc(9 + byteCount);
  resp.writeUInt16BE(txId, 0);
  resp.writeUInt16BE(0, 2);
  resp.writeUInt16BE(3 + byteCount, 4);
  resp[6] = unitId;
  resp[7] = 0x03;
  resp[8] = byteCount;

  for (let i = 0; i < count; i++) {
    resp.writeUInt16BE(readReg(startAddr + i), 9 + i * 2);
  }

  return resp;
}

// ── Modbus TCP server ─────────────────────────────────────────────────────────
const server = net.createServer((socket) => {
  const peer = `${socket.remoteAddress}:${socket.remotePort}`;
  console.log(`[sim] Client connected: ${peer}`);

  let buffer = Buffer.alloc(0);

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 6) {
      const msgLen = buffer.readUInt16BE(4);
      const total  = 6 + msgLen;
      if (buffer.length < total) break;

      const frame   = buffer.slice(0, total);
      buffer        = buffer.slice(total);
      const reply   = handleRequest(frame);
      if (reply) socket.write(reply);
    }
  });

  socket.on("close", () => console.log(`[sim] Client disconnected: ${peer}`));
  socket.on("error", () => {});
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.log(`[sim] Port ${MODBUS_PORT} in use — waiting 3s then retrying…`);
    setTimeout(() => {
      server.close();
      server.listen(MODBUS_PORT, "0.0.0.0");
    }, 3000);
  } else {
    console.error("[sim] Server error:", err.message);
    process.exit(1);
  }
});

server.listen(MODBUS_PORT, "0.0.0.0", () => {
  console.log(`[sim] Modbus TCP server listening on port ${MODBUS_PORT}`);
  console.log(`[sim] Simulating ${CAPACITY_KWH} kWh BESS at ${SIM_SPEED}× real speed`);
  console.log(`[sim] Register map (scale ÷10): 100=SOC 101=Power 102=Voltage 103=Current 104=Temp`);
});

// ── State update loop ─────────────────────────────────────────────────────────
updateState();   // populate immediately
setInterval(() => {
  updateState();
  if (Math.round(Date.now() / 5000) % 1 === 0) {  // log every ~5 s
    const p = powerKw >= 0 ? `+${powerKw}` : `${powerKw}`;
    console.log(`[sim] SOC=${soc.toFixed(1)}%  Power=${p} kW  Mode=${mode}`);
  }
}, UPDATE_MS);

// ── Auto-register in dashboard ────────────────────────────────────────────────
async function autoRegister() {
  const MAX_TRIES = 20;
  const WAIT_MS   = 3000;

  for (let i = 0; i < MAX_TRIES; i++) {
    await new Promise(r => setTimeout(r, i === 0 ? 5000 : WAIT_MS));
    try {
      // Check if already registered
      const list = await fetch(`${API_BASE}/api/v1/bess`).then(r => r.json());
      const existing = list.find(b => b.name === BESS_NAME);
      if (existing) {
        console.log(`[sim] Already registered as BESS id=${existing.id} — skipping auto-register`);
        return;
      }

      const body = {
        name:          BESS_NAME,
        host:          "127.0.0.1",
        port:          MODBUS_PORT,
        unitId:        1,
        pollIntervalMs: 3000,
        regSoc:        100,
        regPower:      101,
        regVoltage:    102,
        regCurrent:    103,
        regTemp:       104,
        scaleFactor:   10,
        capacityKwh:   CAPACITY_KWH,
      };

      const res = await fetch(`${API_BASE}/api/v1/bess`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        const data = await res.json();
        console.log(`[sim] Auto-registered as BESS id=${data.id} ✓`);
        return;
      } else {
        console.warn(`[sim] Register attempt ${i + 1} failed: HTTP ${res.status}`);
      }
    } catch (err) {
      console.warn(`[sim] Register attempt ${i + 1} failed: ${err.message}`);
    }
  }

  console.error("[sim] Could not auto-register after max retries — add manually in dashboard");
}

autoRegister();
