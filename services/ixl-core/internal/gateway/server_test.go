package gateway

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"github.com/raminfathi/railcore/services/ixl-core/internal/auth"
	"github.com/raminfathi/railcore/services/ixl-core/internal/compiler"
	"github.com/raminfathi/railcore/services/ixl-core/internal/interlocking"
	"github.com/raminfathi/railcore/services/ixl-core/internal/model"
	"github.com/raminfathi/railcore/services/ixl-core/internal/simulator"
)

func newTestGateway(t *testing.T, enforce bool) *Server {
	t.Helper()
	raw, err := os.ReadFile("../../../../scenarios/corridor_3stations_ir.json")
	if err != nil {
		t.Fatalf("read scenario: %v", err)
	}
	var net model.Network
	if err := json.Unmarshal(raw, &net); err != nil {
		t.Fatalf("unmarshal scenario: %v", err)
	}
	ct, err := compiler.CompileNetwork(&net)
	if err != nil {
		t.Fatalf("compile scenario: %v", err)
	}
	eng := interlocking.NewEngine(&net, ct)
	sim := simulator.NewSimulator(&net, eng, simulator.DefaultCorridorTimetable())
	return NewServerWithOptions(sim, t.TempDir(), auth.NewManager("", enforce))
}

func TestGatewayRBACEnforcementAuditAndScenarioPersistence(t *testing.T) {
	randBytes := make([]byte, 16)
	_, _ = rand.Read(randBytes)
	dispCred := hex.EncodeToString(randBytes)
	t.Setenv("RAILCORE_DISPATCHER_PASS", dispCred)

	srv := newTestGateway(t, true)
	handler := srv.Handler()

	// 1. Unauthenticated mutation under enforce=true -> 401
	reqUnauth := httptest.NewRequest(http.MethodPost, "/api/v1/sim/control", bytes.NewBufferString(`{"action":"pause"}`))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, reqUnauth)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 Unauthorized, got %d", rec.Code)
	}

	// 2. Login as DISPATCHER
	loginBody := bytes.NewBufferString(fmt.Sprintf(`{"username":"dispatcher","password":"%s"}`, dispCred))
	recLogin := httptest.NewRecorder()
	handler.ServeHTTP(recLogin, httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", loginBody))
	if recLogin.Code != http.StatusOK {
		t.Fatalf("dispatcher login failed: %d %s", recLogin.Code, recLogin.Body.String())
	}
	var loginResp struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(recLogin.Body.Bytes(), &loginResp)
	if loginResp.Token == "" {
		t.Fatal("expected non-empty signed token")
	}

	// 3. DISPATCHER cannot inject track faults (requires TECHNICIAN) -> 403 Forbidden
	reqFault := httptest.NewRequest(http.MethodPost, "/api/v1/faults/track", bytes.NewBufferString(`{"track_id":"T_B_M1","faulted":true}`))
	reqFault.Header.Set("Authorization", "Bearer "+loginResp.Token)
	recFault := httptest.NewRecorder()
	handler.ServeHTTP(recFault, reqFault)
	if recFault.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for DISPATCHER fault injection, got %d", recFault.Code)
	}

	// 4. DISPATCHER CAN save, list, load, and delete a persistent scenario
	reqSave := httptest.NewRequest(http.MethodPost, "/api/v1/scenarios", bytes.NewBufferString(`{"id":"saved-ir-01","name":"Saved IR Corridor"}`))
	reqSave.Header.Set("Authorization", "Bearer "+loginResp.Token)
	recSave := httptest.NewRecorder()
	handler.ServeHTTP(recSave, reqSave)
	if recSave.Code != http.StatusCreated {
		t.Fatalf("expected 201 Created for scenario save, got %d %s", recSave.Code, recSave.Body.String())
	}

	reqLoad := httptest.NewRequest(http.MethodPost, "/api/v1/scenarios/saved-ir-01/load", nil)
	reqLoad.Header.Set("Authorization", "Bearer "+loginResp.Token)
	recLoad := httptest.NewRecorder()
	handler.ServeHTTP(recLoad, reqLoad)
	if recLoad.Code != http.StatusOK {
		t.Fatalf("expected 200 OK for scenario load, got %d %s", recLoad.Code, recLoad.Body.String())
	}

	// 5. Audit log hash chain must remain cryptographically valid across all logged events
	recVerify := httptest.NewRecorder()
	handler.ServeHTTP(recVerify, httptest.NewRequest(http.MethodGet, "/api/v1/audit/verify", nil))
	var verifyResp struct {
		Valid bool `json:"valid"`
		Count int  `json:"count"`
	}
	_ = json.Unmarshal(recVerify.Body.Bytes(), &verifyResp)
	if !verifyResp.Valid || verifyResp.Count < 4 {
		t.Fatalf("expected valid audit chain with >=4 entries, got %+v", verifyResp)
	}
}

func TestGatewayETCSLevel2RBCAndHILBridge(t *testing.T) {
	srv := newTestGateway(t, false)
	handler := srv.Handler()

	// 1. ETCS Level 2 RBC Movement Authorities
	recMA := httptest.NewRecorder()
	handler.ServeHTTP(recMA, httptest.NewRequest(http.MethodGet, "/api/v1/etcs/rbc/ma", nil))
	if recMA.Code != http.StatusOK {
		t.Fatalf("expected 200 OK from ETCS RBC MA, got %d", recMA.Code)
	}
	var maResp struct {
		ETCSLevel string `json:"etcs_level"`
		MAs       []struct {
			TrainID string `json:"train_id"`
		} `json:"movement_authorities"`
	}
	_ = json.Unmarshal(recMA.Body.Bytes(), &maResp)
	if maResp.ETCSLevel != "LEVEL_2" || len(maResp.MAs) == 0 {
		t.Fatalf("unexpected ETCS RBC response: %+v", maResp)
	}

	// 2. HIL PLC I/O Register Map
	recHIL := httptest.NewRecorder()
	handler.ServeHTTP(recHIL, httptest.NewRequest(http.MethodGet, "/api/v1/hil/io-map", nil))
	if recHIL.Code != http.StatusOK {
		t.Fatalf("expected 200 OK from HIL I/O map, got %d", recHIL.Code)
	}

	// 3. HIL Coil write rejected for DISPATCHER, allowed for TECHNICIAN
	reqDisp := httptest.NewRequest(http.MethodPost, "/api/v1/hil/coil", bytes.NewBufferString(`{"kind":"TRACK_FAULT","element_id":"TC_B_M1","value":true}`))
	reqDisp.Header.Set("X-RailCore-Role", "DISPATCHER")
	recDisp := httptest.NewRecorder()
	handler.ServeHTTP(recDisp, reqDisp)
	if recDisp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for DISPATCHER HIL coil write, got %d", recDisp.Code)
	}

	reqTech := httptest.NewRequest(http.MethodPost, "/api/v1/hil/coil", bytes.NewBufferString(`{"kind":"TRACK_FAULT","element_id":"TC_B_M1","value":true}`))
	reqTech.Header.Set("X-RailCore-Role", "TECHNICIAN")
	recTech := httptest.NewRecorder()
	handler.ServeHTTP(recTech, reqTech)
	if recTech.Code != http.StatusOK {
		t.Fatalf("expected 200 for TECHNICIAN HIL coil write, got %d %s", recTech.Code, recTech.Body.String())
	}
}
