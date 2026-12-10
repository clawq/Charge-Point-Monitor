import net from "net";
import { db } from "@workspace/db";
import { bessSystemTable, bessTelemetryTable } from "@workspace/db/schema";

export interface BessState {
  bessId: number;
  connected: boolean;
  lastMessageAt: Date | null;
  socPercent: number | null;
  powerKw: number | null;
  voltageV: number | null;
  currentA: number | null;
  temperatureC: number | null;
  status: string | null;
}

type BessSystem = typeof bessSystemTable.$inferSelect;

const states = new Map<number, BessState>();
const timers = new Map<number, ReturnType<typeof setInterval>>();
let txId = 1;

function emptyState(bessId: number): BessState {
  return {
    bessId,
    connected: false,
    lastMessageAt: null,
    socPercent: null,
    powerKw: null,
    voltageV: null,
    currentA: null,
    temperatureC: null,
    status: null,
  };
}

function toSigned16(v: number): number {
  return v > 32767 ? v - 65536 : v;
}

function buildReadRequest(unitId: number, register: number, count: number): Buffer {
  const tid = txId++ & 0xffff;
  const buf = Buffer.alloc(12);
  buf.writeUInt16BE(tid, 0);   // Transaction ID
  buf.writeUInt16BE(0, 2);     // Protocol ID = 0 (Modbus)
  buf.writeUInt16BE(6, 4);     // Length = 6
  buf.writeUInt8(unitId, 6);   // Unit ID
  buf.writeUInt8(0x03, 7);     // Function code: Read Holding Registers
  buf.writeUInt16BE(register, 8);
  buf.writeUInt16BE(count, 10);
  return buf;
}

function readRegisterTCP(
  host: string,
  port: number,
  unitId: number,
  register: number,
  timeoutMs = 3000,
): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    const req = buildReadRequest(unitId, register, 1);
    let done = false;

    const timer = setTimeout(() => {
      if (!done) { done = true; socket.destroy(); reject(new Error("Modbus TCP timeout")); }
    }, timeoutMs);

    socket.connect(port, host, () => {
      socket.write(req);
    });

    socket.on("data", (buf) => {
      clearTimeout(timer);
      if (!done) {
        done = true;
        socket.destroy();
        if (buf.length < 9) return reject(new Error("Short Modbus response"));
        const fc = buf[7];
        if ((fc! & 0x80) !== 0) return reject(new Error(`Modbus exception: ${buf[8]}`));
        const count = buf[8]!;
        const values: number[] = [];
        for (let i = 0; i < count / 2; i++) {
          values.push(buf.readUInt16BE(9 + i * 2));
        }
        resolve(values);
      }
    });

    socket.on("error", (err) => {
      clearTimeout(timer);
      if (!done) { done = true; socket.destroy(); reject(err); }
    });
  });
}

async function readScaled(
  host: string,
  port: number,
  unitId: number,
  register: number | null | undefined,
  scale: number,
  signed = false,
): Promise<number | null> {
  if (register == null) return null;
  try {
    const vals = await readRegisterTCP(host, port, unitId, register);
    let raw = vals[0] ?? 0;
    if (signed) raw = toSigned16(raw);
    return raw / scale;
  } catch {
    return null;
  }
}

async function pollBess(system: BessSystem): Promise<void> {
  const state = states.get(system.id);
  if (!state) return;

  const { host, port, unitId, scaleFactor } = system;
  const scale = scaleFactor ?? 10;

  let anySuccess = false;

  const soc = await readScaled(host, port, unitId, system.regSoc, scale, false);
  if (soc !== null) { state.socPercent = soc; anySuccess = true; }

  const power = await readScaled(host, port, unitId, system.regPower, scale, true);
  if (power !== null) { state.powerKw = power; anySuccess = true; }

  const voltage = await readScaled(host, port, unitId, system.regVoltage, scale, false);
  if (voltage !== null) { state.voltageV = voltage; anySuccess = true; }

  const current = await readScaled(host, port, unitId, system.regCurrent, scale, true);
  if (current !== null) { state.currentA = current; anySuccess = true; }

  const temp = await readScaled(host, port, unitId, system.regTemp, scale, true);
  if (temp !== null) { state.temperatureC = temp; anySuccess = true; }

  state.connected = anySuccess;
  if (anySuccess) {
    state.lastMessageAt = new Date();
    await persistTelemetry(system.id, state);
  }
}

async function persistTelemetry(bessId: number, state: BessState) {
  try {
    await db.insert(bessTelemetryTable).values({
      bessId,
      socPercent: state.socPercent,
      powerKw: state.powerKw,
      voltageV: state.voltageV,
      currentA: state.currentA,
      temperatureC: state.temperatureC,
      status: state.status,
    });
  } catch (err) {
    console.error(`[BESS ${bessId}] Failed to persist telemetry:`, err);
  }
}

export function connectBess(system: BessSystem): void {
  const { id, host, port, pollIntervalMs } = system;

  if (timers.has(id)) disconnectBess(id);

  const state = emptyState(id);
  states.set(id, state);

  console.log(`[BESS ${id}] Starting Modbus TCP poller → ${host}:${port} every ${pollIntervalMs}ms`);

  pollBess(system).catch(() => {});

  const timer = setInterval(() => {
    pollBess(system).catch(err => console.error(`[BESS ${id}] Poll error:`, err.message));
  }, pollIntervalMs ?? 5000);

  timers.set(id, timer);
}

export function disconnectBess(bessId: number): void {
  const timer = timers.get(bessId);
  if (timer) { clearInterval(timer); timers.delete(bessId); }
  states.delete(bessId);
  console.log(`[BESS ${bessId}] Modbus poller stopped`);
}

export function getBessState(bessId: number): BessState | null {
  return states.get(bessId) ?? null;
}

export function getAllBessStates(): BessState[] {
  return Array.from(states.values());
}

export async function initBessManager(): Promise<void> {
  const systems = await db.select().from(bessSystemTable);
  console.log(`[BessManager] Starting Modbus pollers for ${systems.length} BESS system(s)`);
  for (const system of systems) {
    connectBess(system);
  }
}
