import { pgTable, text, serial, integer, doublePrecision, timestamp, jsonb } from "drizzle-orm/pg-core";

export const locationTable = pgTable("location", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  address: text("address"),
  city: text("city"),
  country: text("country"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const chargePointTable = pgTable("charge_point", {
  id: text("id").primaryKey(),
  locationId: integer("location_id").references(() => locationTable.id),
  status: text("status").notNull().default("Offline"),
  lastSeen: timestamp("last_seen", { withTimezone: true }),
  errorCode: text("error_code").default("NoError"),
  vendor: text("vendor"),
  model: text("model"),
  firmwareVersion: text("firmware_version"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const sessionTable = pgTable("session", {
  id: serial("id").primaryKey(),
  chargePointId: text("charge_point_id").references(() => chargePointTable.id),
  transactionId: integer("transaction_id"),
  idTag: text("id_tag"),
  startTime: timestamp("start_time", { withTimezone: true }),
  endTime: timestamp("end_time", { withTimezone: true }),
  status: text("status").notNull().default("Active"),
  meterStart: integer("meter_start").default(0),
  meterStop: integer("meter_stop"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const telemetryTable = pgTable("telemetry", {
  id: serial("id").primaryKey(),
  time: timestamp("time", { withTimezone: true }).defaultNow(),
  chargePointId: text("charge_point_id").references(() => chargePointTable.id),
  measurand: text("measurand").notNull(),
  value: doublePrecision("value").notNull(),
  unit: text("unit"),
});

export const bessSystemTable = pgTable("bess_system", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  host: text("host").notNull(),
  port: integer("port").notNull().default(502),
  unitId: integer("unit_id").notNull().default(1),
  pollIntervalMs: integer("poll_interval_ms").notNull().default(5000),
  regSoc: integer("reg_soc"),
  regPower: integer("reg_power"),
  regVoltage: integer("reg_voltage"),
  regCurrent: integer("reg_current"),
  regTemp: integer("reg_temp"),
  scaleFactor: integer("scale_factor").notNull().default(10),
  capacityKwh: doublePrecision("capacity_kwh"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const bessTelemetryTable = pgTable("bess_telemetry", {
  id: serial("id").primaryKey(),
  bessId: integer("bess_id").references(() => bessSystemTable.id, { onDelete: "cascade" }),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow(),
  socPercent: doublePrecision("soc_percent"),
  powerKw: doublePrecision("power_kw"),
  voltageV: doublePrecision("voltage_v"),
  currentA: doublePrecision("current_a"),
  temperatureC: doublePrecision("temperature_c"),
  status: text("status"),
  raw: jsonb("raw"),
});

export const ocppLogTable = pgTable("ocpp_log", {
  id:            serial("id").primaryKey(),
  occurredAt:    timestamp("occurred_at", { withTimezone: true }).defaultNow(),
  chargePointId: text("charge_point_id"),
  category:      text("category").notNull(),
  level:         text("level").notNull().default("info"),
  action:        text("action").notNull(),
  message:       text("message").notNull(),
  detail:        text("detail"),
});

export type Location = typeof locationTable.$inferSelect;
export type ChargePoint = typeof chargePointTable.$inferSelect;
export type Session = typeof sessionTable.$inferSelect;
export type TelemetryRecord = typeof telemetryTable.$inferSelect;
export type BessSystem = typeof bessSystemTable.$inferSelect;
export type BessTelemetry = typeof bessTelemetryTable.$inferSelect;
export type OcppLog = typeof ocppLogTable.$inferSelect;
