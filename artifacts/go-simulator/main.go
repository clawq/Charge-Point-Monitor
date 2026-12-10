package main

import (
	"fmt"
	"log"
	"os"
	"time"

	ocpp16 "github.com/lorenzodonini/ocpp-go/ocpp1.6"
	"github.com/lorenzodonini/ocpp-go/ocpp1.6/core"
	"github.com/lorenzodonini/ocpp-go/ocpp1.6/firmware"
	"github.com/lorenzodonini/ocpp-go/ocpp1.6/types"
)

// ── OCPP handler (responds to central-system commands) ─────────────────────

type ChargePointHandler struct{}

func (h *ChargePointHandler) OnChangeAvailability(r *core.ChangeAvailabilityRequest) (*core.ChangeAvailabilityConfirmation, error) {
	return core.NewChangeAvailabilityConfirmation(core.AvailabilityStatusAccepted), nil
}
func (h *ChargePointHandler) OnChangeConfiguration(r *core.ChangeConfigurationRequest) (*core.ChangeConfigurationConfirmation, error) {
	return core.NewChangeConfigurationConfirmation(core.ConfigurationStatusAccepted), nil
}
func (h *ChargePointHandler) OnClearCache(r *core.ClearCacheRequest) (*core.ClearCacheConfirmation, error) {
	return core.NewClearCacheConfirmation(core.ClearCacheStatusAccepted), nil
}
func (h *ChargePointHandler) OnDataTransfer(r *core.DataTransferRequest) (*core.DataTransferConfirmation, error) {
	return core.NewDataTransferConfirmation(core.DataTransferStatusAccepted), nil
}
func (h *ChargePointHandler) OnGetConfiguration(r *core.GetConfigurationRequest) (*core.GetConfigurationConfirmation, error) {
	return core.NewGetConfigurationConfirmation(nil), nil
}
func (h *ChargePointHandler) OnRemoteStartTransaction(r *core.RemoteStartTransactionRequest) (*core.RemoteStartTransactionConfirmation, error) {
	return core.NewRemoteStartTransactionConfirmation(types.RemoteStartStopStatusAccepted), nil
}
func (h *ChargePointHandler) OnRemoteStopTransaction(r *core.RemoteStopTransactionRequest) (*core.RemoteStopTransactionConfirmation, error) {
	return core.NewRemoteStopTransactionConfirmation(types.RemoteStartStopStatusAccepted), nil
}
func (h *ChargePointHandler) OnReset(r *core.ResetRequest) (*core.ResetConfirmation, error) {
	return core.NewResetConfirmation(core.ResetStatusAccepted), nil
}
func (h *ChargePointHandler) OnUnlockConnector(r *core.UnlockConnectorRequest) (*core.UnlockConnectorConfirmation, error) {
	return core.NewUnlockConnectorConfirmation(core.UnlockStatusUnlocked), nil
}
func (h *ChargePointHandler) OnGetDiagnostics(r *firmware.GetDiagnosticsRequest) (*firmware.GetDiagnosticsConfirmation, error) {
	return firmware.NewGetDiagnosticsConfirmation(), nil
}
func (h *ChargePointHandler) OnUpdateFirmware(r *firmware.UpdateFirmwareRequest) (*firmware.UpdateFirmwareConfirmation, error) {
	return firmware.NewUpdateFirmwareConfirmation(), nil
}

// ── Simulation profile ─────────────────────────────────────────────────────

type Profile struct {
	ChargePointID string
	Vendor        string
	Model         string
	IdTag         string
	// Charging parameters
	PowerW       float64 // peak charge power in Watts
	VoltageV     float64 // DC bus voltage in Volts
	EnergyWhTotal float64 // total energy to deliver in Wh
	MeterStartWh  int     // opening meter reading in Wh
	StartSoC      float64 // initial state-of-charge %
	BatteryCapWh  float64 // usable battery capacity in Wh (for SoC calc)
	// Timing: each MeterValues tick represents 'TickSeconds' of real charging,
	// but we wait 'TickRealMs' milliseconds between ticks.
	TickSeconds int
	TickRealMs  int
}

var profiles = map[string]Profile{
	// ── Original dev simulator ────────────────────────────────────────────
	"default": {
		ChargePointID: "sim-cp-01",
		Vendor:        "SimVendor",
		Model:         "SimModel-EV50",
		IdTag:         "RFID-SIM-001",
		PowerW:        7200,
		VoltageV:      230,
		EnergyWhTotal: 18000,
		MeterStartWh:  0,
		StartSoC:      20,
		BatteryCapWh:  50000,
		TickSeconds:   30,
		TickRealMs:    3000,
	},

	// ── Volvo A40 Electric Dump Truck ─────────────────────────────────────
	// 350 kW DC fast-charge, 150 kWh delivered, compressed to ~2 min real-time
	"volvo-a40": {
		ChargePointID: "dump-truck-charger-01",
		Vendor:        "Volvo Trucks",
		Model:         "A40 Electric",
		IdTag:         "RFID-MINING-V40",
		PowerW:        350000, // 350 kW
		VoltageV:      750,    // 750 V DC bus
		EnergyWhTotal: 150000, // 150 kWh to deliver
		MeterStartWh:  1234567,
		StartSoC:      20,
		BatteryCapWh:  300000, // ~300 kWh usable
		// Each tick = 5 min of real charging, shown every 2 seconds
		TickSeconds: 300,
		TickRealMs:  2000,
	},
}

// ── Main ───────────────────────────────────────────────────────────────────

func main() {
	serverURL := os.Getenv("OCPP_SERVER_URL")
	if serverURL == "" {
		serverURL = "ws://localhost:9000"
	}

	profileName := os.Getenv("SIM_PROFILE")
	if profileName == "" {
		profileName = "default"
	}

	p, ok := profiles[profileName]
	if !ok {
		log.Fatalf("Unknown SIM_PROFILE %q. Available: default, volvo-a40\n", profileName)
	}

	log.Printf("=== Profile: %s | %s %s | %.0f kW | %.0f kWh ===\n",
		profileName, p.Vendor, p.Model, p.PowerW/1000, p.EnergyWhTotal/1000)
	log.Printf("Connecting to %s as %s\n", serverURL, p.ChargePointID)

	cp := ocpp16.NewChargePoint(p.ChargePointID, nil, nil)
	handler := &ChargePointHandler{}
	cp.SetCoreHandler(handler)
	cp.SetFirmwareManagementHandler(handler)

	if err := cp.Start(serverURL); err != nil {
		log.Fatalf("Failed to connect: %v\n", err)
	}
	log.Printf("Connected as %s\n", p.ChargePointID)
	time.Sleep(1 * time.Second)

	// ── BootNotification ──────────────────────────────────────────────────
	log.Println("→ BootNotification")
	if _, err := cp.BootNotification(p.Vendor, p.Model); err != nil {
		log.Printf("BootNotification error: %v\n", err)
	}
	time.Sleep(2 * time.Second)

	// ── Available ─────────────────────────────────────────────────────────
	log.Println("→ StatusNotification: Available")
	cp.StatusNotification(1, core.NoError, core.ChargePointStatusAvailable)
	time.Sleep(2 * time.Second)

	// ── StartTransaction ──────────────────────────────────────────────────
	log.Printf("→ StartTransaction  meterStart=%d Wh\n", p.MeterStartWh)
	startConf, err := cp.StartTransaction(1, p.IdTag, p.MeterStartWh, types.NewDateTime(time.Now()))
	if err != nil {
		log.Fatalf("StartTransaction error: %v\n", err)
	}
	txID := startConf.TransactionId
	log.Printf("   Transaction ID=%d\n", txID)
	time.Sleep(1 * time.Second)

	// ── Charging ──────────────────────────────────────────────────────────
	log.Println("→ StatusNotification: Charging")
	cp.StatusNotification(1, core.NoError, core.ChargePointStatusCharging)
	time.Sleep(1 * time.Second)

	// Energy delivered per tick in Wh
	energyPerTickWh := p.PowerW * float64(p.TickSeconds) / 3600.0
	totalTicks := int(p.EnergyWhTotal / energyPerTickWh)
	currentA := p.PowerW / p.VoltageV

	log.Printf("Charging: %.0f ticks × %.1f Wh/tick = %.0f Wh total\n",
		float64(totalTicks), energyPerTickWh, p.EnergyWhTotal)

	meterNow := float64(p.MeterStartWh)
	soc := p.StartSoC

	for i := 1; i <= totalTicks; i++ {
		time.Sleep(time.Duration(p.TickRealMs) * time.Millisecond)

		meterNow += energyPerTickWh
		soc += (energyPerTickWh / p.BatteryCapWh) * 100.0
		if soc > 100 {
			soc = 100
		}

		pct := float64(i) / float64(totalTicks) * 100.0
		log.Printf("  [%3.0f%%] SoC=%.1f%%  Meter=%.0f Wh  Power=%.0f kW  I=%.0f A\n",
			pct, soc, meterNow, p.PowerW/1000, currentA)

		tid := txID
		mv := types.MeterValue{
			Timestamp: types.NewDateTime(time.Now()),
			SampledValue: []types.SampledValue{
				{
					Value:     fmt.Sprintf("%.0f", p.PowerW),
					Measurand: types.MeasurandPowerActiveImport,
					Unit:      types.UnitOfMeasureW,
					Context:   types.ReadingContextSamplePeriodic,
					Format:    types.ValueFormatRaw,
				},
				{
					Value:     fmt.Sprintf("%.1f", soc),
					Measurand: types.MeasueandSoC,
					Unit:      types.UnitOfMeasurePercent,
					Context:   types.ReadingContextSamplePeriodic,
					Format:    types.ValueFormatRaw,
				},
				{
					Value:     fmt.Sprintf("%.0f", p.VoltageV),
					Measurand: types.MeasurandVoltage,
					Unit:      types.UnitOfMeasureV,
					Context:   types.ReadingContextSamplePeriodic,
					Format:    types.ValueFormatRaw,
				},
				{
					Value:     fmt.Sprintf("%.1f", currentA),
					Measurand: types.MeasurandCurrentImport,
					Unit:      types.UnitOfMeasureA,
					Context:   types.ReadingContextSamplePeriodic,
					Format:    types.ValueFormatRaw,
				},
				{
					Value:     fmt.Sprintf("%.0f", meterNow),
					Measurand: types.MeasurandEnergyActiveImportRegister,
					Unit:      types.UnitOfMeasureWh,
					Context:   types.ReadingContextSamplePeriodic,
					Format:    types.ValueFormatRaw,
				},
			},
		}

		if _, err := cp.MeterValues(1, []types.MeterValue{mv},
			func(req *core.MeterValuesRequest) { req.TransactionId = &tid },
		); err != nil {
			log.Printf("  MeterValues error: %v\n", err)
		}
	}

	// ── StopTransaction ───────────────────────────────────────────────────
	meterStop := p.MeterStartWh + int(p.EnergyWhTotal)
	log.Printf("→ StopTransaction  meterStop=%d Wh (delivered %.1f kWh)  finalSoC=%.1f%%\n",
		meterStop, p.EnergyWhTotal/1000, soc)
	_, err = cp.StopTransaction(meterStop, types.NewDateTime(time.Now()), txID,
		func(req *core.StopTransactionRequest) { req.Reason = core.ReasonEVDisconnected },
	)
	if err != nil {
		log.Printf("StopTransaction error: %v\n", err)
	}
	time.Sleep(2 * time.Second)

	// ── Available again ───────────────────────────────────────────────────
	log.Println("→ StatusNotification: Available")
	cp.StatusNotification(1, core.NoError, core.ChargePointStatusAvailable)
	time.Sleep(2 * time.Second)

	log.Printf("=== Simulation complete | %.0f kWh delivered | finalSoC=%.1f%% ===\n",
		p.EnergyWhTotal/1000, soc)
	cp.Stop()
}
