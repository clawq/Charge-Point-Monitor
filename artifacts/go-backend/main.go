package main

import (
        "context"
        "fmt"
        "log"
        "os"
        "time"

        "github.com/jackc/pgx/v5/pgxpool"
        ocpp16 "github.com/lorenzodonini/ocpp-go/ocpp1.6"
        "github.com/lorenzodonini/ocpp-go/ocpp1.6/core"
        "github.com/lorenzodonini/ocpp-go/ocpp1.6/firmware"
        "github.com/lorenzodonini/ocpp-go/ocpp1.6/types"
)

var db *pgxpool.Pool

func main() {
        databaseURL := os.Getenv("AIVEN_DATABASE_URL")
        if databaseURL == "" {
                databaseURL = os.Getenv("DATABASE_URL")
        }
        if databaseURL == "" {
                log.Fatal("AIVEN_DATABASE_URL or DATABASE_URL environment variable is required")
        }

        var err error
        db, err = pgxpool.New(context.Background(), databaseURL)
        if err != nil {
                log.Fatalf("Unable to connect to database: %v\n", err)
        }
        defer db.Close()

        if err := db.Ping(context.Background()); err != nil {
                log.Fatalf("Database ping failed: %v\n", err)
        }
        log.Println("Database connected successfully")

        go startOfflineWatcher()

        // Start OCPP WebSocket server (blocks)
        startOCPPServer()
}

// writeLog inserts a structured log entry into ocpp_log.
// level: "info" | "warn" | "error"
// category: "event" | "error" | "session"
func writeLog(chargePointId, category, level, action, message, detail string) {
        var cpIdPtr *string
        if chargePointId != "" {
                cpIdPtr = &chargePointId
        }
        var detailPtr *string
        if detail != "" {
                detailPtr = &detail
        }
        _, err := db.Exec(context.Background(),
                `INSERT INTO ocpp_log (charge_point_id, category, level, action, message, detail)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                cpIdPtr, category, level, action, message, detailPtr,
        )
        if err != nil {
                log.Printf("writeLog error: %v\n", err)
        }
}

func startOfflineWatcher() {
        ticker := time.NewTicker(1 * time.Minute)
        defer ticker.Stop()
        for range ticker.C {
                cutoff := time.Now().Add(-5 * time.Minute)
                _, err := db.Exec(context.Background(),
                        `UPDATE charge_point SET status = 'Offline' WHERE last_seen < $1 AND status != 'Offline'`,
                        cutoff,
                )
                if err != nil {
                        log.Printf("Offline watcher error: %v\n", err)
                } else {
                        log.Println("Offline watcher: checked for stale chargers")
                }
        }
}

// OCPPHandler implements core.CentralSystemHandler and firmware.CentralSystemHandler
type OCPPHandler struct{}

func (h *OCPPHandler) OnBootNotification(chargePointId string, request *core.BootNotificationRequest) (*core.BootNotificationConfirmation, error) {
        log.Printf("BootNotification from %s: vendor=%s model=%s\n", chargePointId, request.ChargePointVendor, request.ChargePointModel)

        msg := fmt.Sprintf("Boot: vendor=%s model=%s firmware=%s", request.ChargePointVendor, request.ChargePointModel, request.FirmwareVersion)
        writeLog(chargePointId, "event", "info", "BootNotification", msg, "")

        _, err := db.Exec(context.Background(),
                `INSERT INTO charge_point (id, status, last_seen, vendor, model, firmware_version)
                 VALUES ($1, 'Available', NOW(), $2, $3, $4)
                 ON CONFLICT (id) DO UPDATE SET
                   status = 'Available',
                   last_seen = NOW(),
                   vendor = EXCLUDED.vendor,
                   model = EXCLUDED.model,
                   firmware_version = EXCLUDED.firmware_version`,
                chargePointId,
                request.ChargePointVendor,
                request.ChargePointModel,
                request.FirmwareVersion,
        )
        if err != nil {
                log.Printf("DB error in BootNotification: %v\n", err)
                writeLog(chargePointId, "error", "error", "BootNotification", "DB error saving boot notification", err.Error())
        }

        return core.NewBootNotificationConfirmation(types.NewDateTime(time.Now()), 60, core.RegistrationStatusAccepted), nil
}

func (h *OCPPHandler) OnHeartbeat(chargePointId string, request *core.HeartbeatRequest) (*core.HeartbeatConfirmation, error) {
        log.Printf("Heartbeat from %s\n", chargePointId)

        writeLog(chargePointId, "event", "info", "Heartbeat", "Heartbeat received", "")

        _, err := db.Exec(context.Background(),
                `UPDATE charge_point SET last_seen = NOW() WHERE id = $1`,
                chargePointId,
        )
        if err != nil {
                log.Printf("DB error in Heartbeat: %v\n", err)
                writeLog(chargePointId, "error", "error", "Heartbeat", "DB error updating last_seen", err.Error())
        }

        return core.NewHeartbeatConfirmation(types.NewDateTime(time.Now())), nil
}

func (h *OCPPHandler) OnMeterValues(chargePointId string, request *core.MeterValuesRequest) (*core.MeterValuesConfirmation, error) {
        log.Printf("MeterValues from %s: %d sampled values\n", chargePointId, len(request.MeterValue))

        var detail string
        for _, mv := range request.MeterValue {
                for _, sv := range mv.SampledValue {
                        value := 0.0
                        fmt.Sscanf(sv.Value, "%f", &value)
                        detail += fmt.Sprintf("%s=%.2f%s ", sv.Measurand, value, sv.Unit)
                        _, err := db.Exec(context.Background(),
                                `INSERT INTO telemetry (time, charge_point_id, measurand, value, unit)
                                 VALUES (NOW(), $1, $2, $3, $4)`,
                                chargePointId,
                                string(sv.Measurand),
                                value,
                                string(sv.Unit),
                        )
                        if err != nil {
                                log.Printf("DB error inserting telemetry: %v\n", err)
                        }
                }
        }

        msg := fmt.Sprintf("%d meter value(s) received", len(request.MeterValue))
        writeLog(chargePointId, "session", "info", "MeterValues", msg, detail)

        return core.NewMeterValuesConfirmation(), nil
}

func (h *OCPPHandler) OnStartTransaction(chargePointId string, request *core.StartTransactionRequest) (*core.StartTransactionConfirmation, error) {
        log.Printf("StartTransaction from %s: idTag=%s meterStart=%d\n", chargePointId, request.IdTag, request.MeterStart)

        var transactionID int
        err := db.QueryRow(context.Background(),
                `INSERT INTO session (charge_point_id, id_tag, start_time, status, meter_start)
                 VALUES ($1, $2, NOW(), 'Active', $3) RETURNING id`,
                chargePointId, request.IdTag, request.MeterStart,
        ).Scan(&transactionID)
        if err != nil {
                log.Printf("DB error in StartTransaction: %v\n", err)
                writeLog(chargePointId, "error", "error", "StartTransaction", "DB error creating session", err.Error())
                transactionID = 1
        }

        msg := fmt.Sprintf("Session #%d started — idTag=%s meterStart=%d Wh", transactionID, request.IdTag, request.MeterStart)
        writeLog(chargePointId, "session", "info", "StartTransaction", msg, fmt.Sprintf("transactionId=%d", transactionID))

        _, err = db.Exec(context.Background(),
                `UPDATE charge_point SET status = 'Charging', last_seen = NOW() WHERE id = $1`,
                chargePointId,
        )
        if err != nil {
                log.Printf("DB error updating status in StartTransaction: %v\n", err)
        }

        idTagInfo := &types.IdTagInfo{Status: types.AuthorizationStatusAccepted}
        return core.NewStartTransactionConfirmation(idTagInfo, transactionID), nil
}

func (h *OCPPHandler) OnStopTransaction(chargePointId string, request *core.StopTransactionRequest) (*core.StopTransactionConfirmation, error) {
        log.Printf("StopTransaction from %s: transactionId=%d meterStop=%d\n", chargePointId, request.TransactionId, request.MeterStop)

        _, err := db.Exec(context.Background(),
                `UPDATE session SET end_time = NOW(), status = 'Completed', meter_stop = $1
                 WHERE id = $2`,
                request.MeterStop, request.TransactionId,
        )
        if err != nil {
                log.Printf("DB error in StopTransaction: %v\n", err)
                writeLog(chargePointId, "error", "error", "StopTransaction", "DB error completing session", err.Error())
        }

        energy := 0
        if request.MeterStop > 0 {
                energy = request.MeterStop
        }
        msg := fmt.Sprintf("Session #%d ended — meterStop=%d Wh reason=%s", request.TransactionId, energy, request.Reason)
        writeLog(chargePointId, "session", "info", "StopTransaction", msg, fmt.Sprintf("transactionId=%d reason=%s", request.TransactionId, request.Reason))

        _, err = db.Exec(context.Background(),
                `UPDATE charge_point SET status = 'Available', last_seen = NOW() WHERE id = $1`,
                chargePointId,
        )
        if err != nil {
                log.Printf("DB error updating status in StopTransaction: %v\n", err)
        }

        return core.NewStopTransactionConfirmation(), nil
}

func (h *OCPPHandler) OnStatusNotification(chargePointId string, request *core.StatusNotificationRequest) (*core.StatusNotificationConfirmation, error) {
        log.Printf("StatusNotification from %s: status=%s errorCode=%s\n", chargePointId, request.Status, request.ErrorCode)

        statusStr := string(request.Status)
        errorCodeStr := string(request.ErrorCode)

        // Determine category and level based on error code
        category := "event"
        level := "info"
        if errorCodeStr != "" && errorCodeStr != "NoError" {
                category = "error"
                level = "error"
        }

        info := request.Info
        vendorError := request.VendorErrorCode
        detail := fmt.Sprintf("status=%s errorCode=%s connectorId=%d", statusStr, errorCodeStr, request.ConnectorId)
        if info != "" {
                detail += " info=" + info
        }
        if vendorError != "" {
                detail += " vendorError=" + vendorError
        }

        msg := fmt.Sprintf("Status → %s (error: %s)", statusStr, errorCodeStr)
        writeLog(chargePointId, category, level, "StatusNotification", msg, detail)

        _, err := db.Exec(context.Background(),
                `UPDATE charge_point SET status = $1, error_code = $2, last_seen = NOW() WHERE id = $3`,
                statusStr, errorCodeStr, chargePointId,
        )
        if err != nil {
                log.Printf("DB error in StatusNotification: %v\n", err)
                writeLog(chargePointId, "error", "error", "StatusNotification", "DB error saving status", err.Error())
        }

        return core.NewStatusNotificationConfirmation(), nil
}

func (h *OCPPHandler) OnAuthorize(chargePointId string, request *core.AuthorizeRequest) (*core.AuthorizeConfirmation, error) {
        log.Printf("Authorize from %s: idTag=%s\n", chargePointId, request.IdTag)
        writeLog(chargePointId, "event", "info", "Authorize", fmt.Sprintf("Authorization request for idTag=%s → Accepted", request.IdTag), "")
        idTagInfo := &types.IdTagInfo{Status: types.AuthorizationStatusAccepted}
        return core.NewAuthorizationConfirmation(idTagInfo), nil
}

func (h *OCPPHandler) OnDataTransfer(chargePointId string, request *core.DataTransferRequest) (*core.DataTransferConfirmation, error) {
        log.Printf("DataTransfer from %s\n", chargePointId)
        writeLog(chargePointId, "event", "info", "DataTransfer", fmt.Sprintf("Data transfer vendorId=%s messageId=%s", request.VendorId, request.MessageId), fmt.Sprintf("%v", request.Data))
        return core.NewDataTransferConfirmation(core.DataTransferStatusAccepted), nil
}

func (h *OCPPHandler) OnDiagnosticsStatusNotification(chargePointId string, request *firmware.DiagnosticsStatusNotificationRequest) (*firmware.DiagnosticsStatusNotificationConfirmation, error) {
        log.Printf("DiagnosticsStatusNotification from %s\n", chargePointId)
        writeLog(chargePointId, "event", "info", "DiagnosticsStatus", fmt.Sprintf("Diagnostics status: %s", request.Status), "")
        return firmware.NewDiagnosticsStatusNotificationConfirmation(), nil
}

func (h *OCPPHandler) OnFirmwareStatusNotification(chargePointId string, request *firmware.FirmwareStatusNotificationRequest) (*firmware.FirmwareStatusNotificationConfirmation, error) {
        log.Printf("FirmwareStatusNotification from %s\n", chargePointId)
        writeLog(chargePointId, "event", "info", "FirmwareStatus", fmt.Sprintf("Firmware status: %s", request.Status), "")
        return firmware.NewFirmwareStatusNotificationConfirmation(), nil
}

func startOCPPServer() {
        wsPort := 9000
        log.Printf("OCPP WebSocket server starting on port %d\n", wsPort)

        handler := &OCPPHandler{}
        centralSystem := ocpp16.NewCentralSystem(nil, nil)
        centralSystem.SetCoreHandler(handler)
        centralSystem.SetFirmwareManagementHandler(handler)

        centralSystem.SetNewChargePointHandler(func(chargePoint ocpp16.ChargePointConnection) {
                log.Printf("New charge point connected: %s\n", chargePoint.ID())
                writeLog(chargePoint.ID(), "event", "info", "Connected", "Charge point connected to OCPP server", "")
        })

        centralSystem.SetChargePointDisconnectedHandler(func(chargePoint ocpp16.ChargePointConnection) {
                log.Printf("Charge point disconnected: %s\n", chargePoint.ID())
                writeLog(chargePoint.ID(), "event", "warn", "Disconnected", "Charge point disconnected from OCPP server", "")
                _, err := db.Exec(context.Background(),
                        `UPDATE charge_point SET status = 'Offline' WHERE id = $1`,
                        chargePoint.ID(),
                )
                if err != nil {
                        log.Printf("DB error marking charger offline: %v\n", err)
                }
        })

        log.Printf("OCPP Central System listening on :%d\n", wsPort)
        centralSystem.Start(wsPort, "/{id}")
}
